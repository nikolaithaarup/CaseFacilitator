import { Buffer } from "node:buffer";
import crypto from "node:crypto";
import { validateFacilitatorGrant } from "./bridge.mjs";

const MAX_LEASE_MS = 5 * 60_000;
const RENEWAL_THRESHOLD_MS = 3 * 60_000;
const CONTEXT = "synapse-facilitator-descriptor-v1";
export class FacilitatorRenewalError extends Error {
  constructor(code, status = 503) {
    super(code);
    this.status = status;
  }
}
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  return JSON.stringify(value);
}
function equal(left, right) {
  const a = Buffer.from(String(left ?? "")), b = Buffer.from(String(right ?? ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export function shouldRenewFacilitator(session, now = Date.now()) {
  const expiry = Date.parse(session.leaseExpiresAt);
  return expiry > now && expiry - now <= RENEWAL_THRESHOLD_MS;
}
export function renewalRequest(session) {
  const entitlement = session?.descriptor?.entitlement;
  const moduleSessionId = session?.descriptor?.moduleSessionId;
  if (session?.descriptor?.contractVersion !== "1.0" ||
      !/^mod_[A-Za-z0-9]+$/.test(moduleSessionId ?? "") ||
      !/^lea_[A-Za-z0-9]+$/.test(entitlement?.id ?? "") ||
      entitlement?.moduleKey !== "FACILITATOR" || entitlement.subjectType !== "STAFF" ||
      entitlement.trainingSessionId !== session.facilitatorSessionId ||
      entitlement.revocationVersion !== session.revocationVersion ||
      !Number.isSafeInteger(session.revocationVersion) || session.revocationVersion < 1 ||
      !Number.isFinite(Date.parse(entitlement.issuedAt)) || !Number.isFinite(Date.parse(entitlement.expiresAt)) ||
      entitlement.expiresAt !== session.leaseExpiresAt) throw new FacilitatorRenewalError("INVALID_SESSION", 401);
  return { moduleSessionId, entitlementLeaseId: entitlement.id, revocationVersion: session.revocationVersion };
}
export function verifyFacilitatorRenewal(response, session, secret, now = Date.now()) {
  renewalRequest(session);
  if (!secret || typeof response?.signedDescriptor !== "string" ||
      response.descriptorSignature?.algorithm !== "HMAC-SHA256" ||
      typeof response.descriptorSignature.value !== "string") throw new FacilitatorRenewalError("INVALID_RESPONSE");
  const expected = crypto.createHmac("sha256", secret).update(CONTEXT).update(Buffer.from([0])).update(response.signedDescriptor).digest("base64url");
  if (!equal(expected, response.descriptorSignature.value)) throw new FacilitatorRenewalError("INVALID_SIGNATURE");
  let next;
  try { next = JSON.parse(response.signedDescriptor); } catch { throw new FacilitatorRenewalError("INVALID_DESCRIPTOR"); }
  if (canonical(next) !== canonical(response.descriptor) || !next?.entitlement || Object.keys(next).sort().join(",") !== "contractVersion,entitlement,moduleSessionId") throw new FacilitatorRenewalError("INVALID_DESCRIPTOR");
  const previous = session.descriptor;
  const { issuedAt, expiresAt, ...fixedNext } = next.entitlement;
  const { issuedAt: previousIssuedAt, expiresAt: previousExpiresAt, ...fixedPrevious } = previous.entitlement;
  if (!previousExpiresAt || next.contractVersion !== previous.contractVersion || next.moduleSessionId !== previous.moduleSessionId ||
      canonical(fixedNext) !== canonical(fixedPrevious) || next.entitlement.status !== "ACTIVE") throw new FacilitatorRenewalError("BINDING_MISMATCH");
  const issue = Date.parse(issuedAt), expiry = Date.parse(expiresAt);
  if (!Number.isFinite(issue) || !Number.isFinite(expiry) || issue < Date.parse(previousIssuedAt) ||
      issue > now + 5000 || expiry <= now || expiry <= issue || expiry - issue > MAX_LEASE_MS) throw new FacilitatorRenewalError("INVALID_EXPIRY");
  return { ...session, descriptor: next, leaseExpiresAt: expiresAt };
}
function exactGrant(grant, session, now) {
  const entitlement = session.descriptor.entitlement;
  return validateFacilitatorGrant(grant, session, now) && grant.organisationId === entitlement.organisationId &&
    grant.subjectId === entitlement.subjectId && grant.trainingSessionId === entitlement.trainingSessionId &&
    grant.authorisedRole === "INSTRUCTOR_LEAD" && Date.parse(session.leaseExpiresAt) > now;
}
export async function applyFacilitatorRenewal({ db, session, response, secret, timestamp, now = () => Date.now() }) {
  // A concurrent Portal revoke or local replacement conflicts with this write.
  // Never revive an expired grant or accept a stale response from another launch.
  const ref = db.doc("facilitatorAccessGrants/" + session.firebaseUid);
  const updated = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const instant = now();
    const next = verifyFacilitatorRenewal(response, session, secret, instant);
    const grant = snap.exists ? snap.data() : null;
    if (!exactGrant(grant, session, instant)) throw new FacilitatorRenewalError("GRANT_REVOKED_OR_EXPIRED", 403);
    const issue = Date.parse(next.descriptor.entitlement.issuedAt);
    if ((grant.portalLeaseIssuedAt?.toMillis?.() ?? 0) > issue) throw new FacilitatorRenewalError("OLDER_RENEWAL_RESPONSE");
    tx.update(ref, { leaseExpiresAt: timestamp(Date.parse(next.leaseExpiresAt)), portalLeaseIssuedAt: timestamp(issue), lastValidatedAt: timestamp(instant), updatedAt: timestamp(instant) });
    return next;
  });
  return updated;
}
export async function deactivateExactFacilitatorGrant({ db, session, timestamp, now = () => Date.now() }) {
  const ref = db.doc("facilitatorAccessGrants/" + session.firebaseUid);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref), grant = snap.exists ? snap.data() : null;
    if (grant && exactGrant(grant, session, now())) {
      tx.update(ref, { active: false, updatedAt: timestamp(now()), revokedReason: "PORTAL_LEASE_RENEWAL_DENIED" });
    }
  });
}
export async function requestFacilitatorRenewal(session, { portal, secret, fetchImpl = fetch }) {
  const body = renewalRequest(session);
  // Deployment-configured service origin only. Never allow URL/credentials
  // from a browser or follow redirects. Preview live services remain disabled.
  const url = new URL(portal);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      url.pathname !== "/" || !secret) throw new FacilitatorRenewalError("RENEWAL_CONFIGURATION");
  const res = await fetchImpl(new URL("/api/modules/facilitator/renew", url), {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
    headers: { "content-type": "application/json", authorization: "Bearer " + secret }, body: JSON.stringify(body),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    // Wrong service credential is configuration, not an authoritative user
    // denial. Only the authenticated service's exact denial codes revoke.
    if ((res.status === 401 && body.error === "PRODUCT_SESSION_INVALID") ||
        (res.status === 403 && body.error === "RENEWAL_DENIED")) throw new FacilitatorRenewalError(body.error, res.status);
    throw new FacilitatorRenewalError("PORTAL_UNAVAILABLE");
  }
  return res.json();
}
