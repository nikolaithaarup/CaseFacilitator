import { createHmac, timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";

// Private in-process contract for synthetic review. No HTTP route or client import.
// A deployment would require a separately approved product project, verified
// read-only service principal and transactionally shared nonce store.
const project = "demo-synapse-facilitator";
const issuer = "urn:synapse:portal:review";
const audience = "casefacilitator:aggregates:v1";

// One lookahead match prevents passing a truncated count off as an exact total.
const maxMatches = 10_000;
async function count(query) {
  try {
    const value = (await query.limit(maxMatches + 1).count().get()).data().count;
    return Number.isSafeInteger(value) && value >= 0 && value <= maxMatches ? value : null;
  } catch {
    return null;
  }
}

async function totals(db) {
  return { sessions: await count(db.collection("simulationSessions")) };
}

export async function reviewSnapshot({ db, key, consumeNonce }, body, signature) {
  if (db?.projectId !== project || !Buffer.isBuffer(key) || key.length !== 32 ||
      typeof body !== "string" || Buffer.byteLength(body) > 1024 ||
      typeof signature !== "string" || !/^[0-9a-f]{64}$/.test(signature)) return null;
  const mac = purpose => createHmac("sha256", key).update(purpose + "\n");
  if (!timingSafeEqual(mac("request").update(body).digest(), Buffer.from(signature, "hex"))) return null;
  let timer;
  let timedOut = false;
  const read = async () => {
    const grant = JSON.parse(body);
    if (!grant || typeof grant !== "object" || Object.keys(grant).length !== 9 ||
        grant.v !== 1 || grant.issuer !== issuer || grant.audience !== audience ||
        grant.project !== project || grant.environment !== "review" || grant.role !== "PLATFORM_OPERATOR" ||
        grant.scope !== "overview.read" || typeof grant.nonce !== "string" ||
        !/^[a-f0-9]{48}$/.test(grant.nonce) || !Number.isSafeInteger(grant.issued) ||
        Math.abs(Date.now() - grant.issued) > 20_000) return null;
    if (await consumeNonce(grant.nonce, 60_000) !== true || timedOut) return null;
    const counts = await totals(db);
    const payload = JSON.stringify({
      v: 1, issuer: audience, audience: issuer, environment: "review", project,
      nonce: grant.nonce, asOf: new Date().toISOString(), counts,
    });
    return { payload, signature: mac("response").update(payload).digest("hex") };
  };
  try {
    return await Promise.race([read(), new Promise(resolve => {
      timer = setTimeout(() => { timedOut = true; resolve(null); }, 2000);
    })]);
  } catch { return null; }
  finally { clearTimeout(timer); }
}
