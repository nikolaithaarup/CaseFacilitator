import assert from "node:assert/strict";
import { test } from "node:test";
import { createHmac, randomBytes } from "node:crypto";
import { reviewSnapshot } from "./portal-aggregates.mjs";

test("casefacilitator review reads bounded aggregate counters only", async () => {
  const grant = {
    v: 1, issuer: "urn:synapse:portal:review", audience: "casefacilitator:aggregates:v1", project: "demo-synapse-facilitator",
    role: "PLATFORM_OPERATOR", scope: "overview.read", environment: "review",
    nonce: randomBytes(24).toString("hex"), issued: Date.now(),
  };
  const key = randomBytes(32);
  const mac = (purpose, text) => createHmac("sha256", key).update(purpose + "\n" + text).digest("hex");
  const calls = [];
  let value = 501;
  const limits = [];
  const query = {
    limit: n => { limits.push(n); return query; },
    count: () => ({ get: async () => ({ data: () => ({ count: value, private: "private-fixture" }) }) }),
    where: (...args) => { calls.push(args); return query; },
  };
  const seen = new Set();
  const source = {
    db: { projectId: grant.project, collection: name => { calls.push(name); return query; } },
    key, consumeNonce: async nonce => {
      if (seen.has(nonce)) return false;
      seen.add(nonce);
      return true;
    },
  };
  const run = (change = {}, receiver = source) => {
    const body = JSON.stringify({ ...grant, ...change });
    return reviewSnapshot(receiver, body, mac("request", body));
  };
  for (const change of [
    { issuer: "other" }, { audience: "other" }, { role: "PARTICIPANT" }, { scope: "admin.write" },
    { environment: "production" }, { project: "other" }, { id: "private-fixture" }, { issued: 0 },
    { nonce: "" }, { payload: "x".repeat(1100) },
  ]) assert.equal(await run(change), null);
  assert.equal(await run({}, { ...source, key: randomBytes(32) }), null);
  assert.equal(await run({}, { ...source, db: { ...source.db, projectId: "other" } }), null);
  assert.deepEqual(calls, []);
  const result = await run();
  assert.equal(result.signature, mac("response", result.payload));
  assert.deepEqual(JSON.parse(result.payload).counts, { sessions: 501 });
  assert.doesNotMatch(result.payload, /private-fixture|private|member|patient|joinCode|email|uid/);
  assert.deepEqual(calls, ["simulationSessions"]);
  assert.deepEqual(limits, Array(1).fill(10_001));
  assert.equal(await run(), null);
  assert.equal(limits.length, 1);
  value = 10_000;
  assert.equal(JSON.parse((await run({ nonce: "c".repeat(48) })).payload).counts.sessions, 10_000);
  value = 10_001;
  assert.equal(JSON.parse((await run({ nonce: "d".repeat(48) })).payload).counts.sessions, null);
  const unreadable = { ...source, db: { ...source.db, collection: () => ({ ...query, limit: () => { throw Error("offline"); } }) } };
  const missing = await run({ nonce: "e".repeat(48) }, unreadable);
  assert.equal(JSON.parse(missing.payload).counts.sessions, null);
  value = 0;
  assert.equal(JSON.parse((await run({ nonce: "a".repeat(48) })).payload).counts.sessions, 0);
  value = -1;
  assert.equal(JSON.parse((await run({ nonce: "b".repeat(48) })).payload).counts.sessions, null);
});
