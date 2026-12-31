import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { applyFacilitatorRenewal, deactivateExactFacilitatorGrant, requestFacilitatorRenewal, shouldRenewFacilitator, verifyFacilitatorRenewal } from "../api/_lib/lease-renewal.mjs";

const now = Date.parse("2026-12-31T12:00:00.000Z");
const iso = (value) => new Date(value).toISOString();
const secret = "never-used-outside-this-synthetic-test";
const session = {
  status: "ACTIVE", firebaseUid: "synthetic-instructor", facilitatorSessionId: "review", accessBinding: "signed-local-binding",
  revocationVersion: 1, leaseExpiresAt: iso(now + 60_000),
  descriptor: { contractVersion: "1.0", moduleSessionId: "mod_one", entitlement: {
    id: "lea_one", schemaVersion: 1, contractVersion: "1.0", launchId: "lau_one", moduleKey: "FACILITATOR", audience: "synapse-facilitator-v1",
    organisationId: "synthetic-school", trainingSessionId: "review", subjectType: "STAFF", subjectId: "synthetic-staff",
    participantId: null, staffUserId: "synthetic-staff", unitId: null, allowedCapabilities: ["FACILITATOR_SESSION_CONTROL"],
    issuedAt: iso(now - 240_000), expiresAt: iso(now + 60_000), revocationVersion: 1, status: "ACTIVE", invalidatedAt: null,
  } },
};
function response(entitlement = {}, descriptor = {}) {
  const next = { ...session.descriptor, entitlement: { ...session.descriptor.entitlement, issuedAt: iso(now), expiresAt: iso(now + 300_000), ...entitlement }, ...descriptor };
  const signedDescriptor = JSON.stringify(next);
  return { descriptor: next, signedDescriptor, descriptorSignature: { algorithm: "HMAC-SHA256", value: createHmac("sha256", secret).update("synapse-facilitator-descriptor-v1\0").update(signedDescriptor).digest("base64url") } };
}
const stamp = (value) => ({ toMillis: () => value });
function freshGrant() {
  return { active: true, subjectType: "STAFF", subjectId: "synthetic-staff", organisationId: "synthetic-school", capability: "INSTRUCTOR", trainingSessionId: "review", facilitatorSessionId: "review", revocationVersion: 1, accessBinding: "signed-local-binding", authorisedRole: "INSTRUCTOR_LEAD", leaseExpiresAt: stamp(now + 60_000) };
}
function repository(grant = freshGrant()) {
  const writes = [];
  return { get grant() { return grant; }, writes, doc: () => ({}), runTransaction: async (operation) => operation({
    get: async () => ({ exists: true, data: () => grant }),
    update: (_ref, update) => { writes.push(update); grant = { ...grant, ...update }; },
  }) };
}
test("a signed response extends the same lease and preserves the exact identity and exercise", () => {
  assert.equal(shouldRenewFacilitator(session, now), true);
  assert.equal(shouldRenewFacilitator({ ...session, leaseExpiresAt: iso(now + 240_000) }, now), false);
  assert.equal(shouldRenewFacilitator({ ...session, leaseExpiresAt: iso(now) }, now), false);
  const updated = verifyFacilitatorRenewal(response(), session, secret, now);
  assert.equal(updated.firebaseUid, session.firebaseUid);
  assert.equal(updated.facilitatorSessionId, session.facilitatorSessionId);
  assert.equal(updated.accessBinding, session.accessBinding);
  assert.equal(updated.leaseExpiresAt, iso(now + 300_000));
});
test("reject forged signatures, mismatched body, cross-subject/product/grant, broadened capability and excessive expiry", () => {
  const forged = response();
  forged.descriptorSignature.value = "forged";
  assert.throws(() => verifyFacilitatorRenewal(forged, session, secret, now), /INVALID_SIGNATURE/);
  const mismatch = response();
  mismatch.descriptor = { ...mismatch.descriptor, moduleSessionId: "mod_other" };
  assert.throws(() => verifyFacilitatorRenewal(mismatch, session, secret, now), /INVALID_DESCRIPTOR/);
  for (const patch of [{ subjectId: "other" }, { moduleKey: "PPJ" }, { organisationId: "other" }, { revocationVersion: 2 }, { allowedCapabilities: ["ADMIN"] }, { id: "lea_other" }]) {
    assert.throws(() => verifyFacilitatorRenewal(response(patch), session, secret, now), /BINDING_MISMATCH/);
  }
  assert.throws(() => verifyFacilitatorRenewal(response({ expiresAt: iso(now + 300_001) }), session, secret, now), /INVALID_EXPIRY/);
  assert.throws(() => verifyFacilitatorRenewal(response({ expiresAt: iso(now) }), session, secret, now), /INVALID_EXPIRY/);
});
test("transactional retry of an identical signed renewal leaves one exact grant; stale or revoked grant cannot revive", async () => {
  const db = repository();
  const options = { db, session, response: response(), secret, timestamp: stamp, now: () => now };
  await applyFacilitatorRenewal(options);
  await applyFacilitatorRenewal(options);
  assert.equal(db.grant.leaseExpiresAt.toMillis(), now + 300_000);
  assert.equal(db.grant.revocationVersion, 1);
  assert.equal(db.grant.accessBinding, session.accessBinding);
  for (const grant of [{ ...freshGrant(), active: false }, { ...freshGrant(), revocationVersion: 2 }, { ...freshGrant(), accessBinding: "different" }, { ...freshGrant(), leaseExpiresAt: stamp(now) }, { ...freshGrant(), organisationId: "different" }]) {
    const other = repository(grant);
    await assert.rejects(applyFacilitatorRenewal({ ...options, db: other }), /GRANT_REVOKED_OR_EXPIRED/);
    assert.equal(other.writes.length, 0);
  }
  const newer = repository({ ...freshGrant(), portalLeaseIssuedAt: stamp(now + 1000) });
  await assert.rejects(applyFacilitatorRenewal({ ...options, db: newer }), /OLDER_RENEWAL_RESPONSE/);
});
test("authoritative denial deactivates only the exact old grant", async () => {
  const db = repository();
  await deactivateExactFacilitatorGrant({ db, session, timestamp: stamp, now: () => now });
  assert.equal(db.grant.active, false);
  const newer = repository({ ...freshGrant(), accessBinding: "another-launch" });
  await deactivateExactFacilitatorGrant({ db: newer, session, timestamp: stamp, now: () => now });
  assert.equal(newer.grant.active, true);
  assert.equal(newer.writes.length, 0);
});
test("real service request uses only explicit HTTPS origin and retries unavailable response instead of claiming denial", async () => {
  const portal = "https://portal.example.test";
  const result = await requestFacilitatorRenewal(session, { portal, secret, fetchImpl: async (url, init) => {
    assert.equal(String(url), portal + "/api/modules/facilitator/renew");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.authorization, "Bearer " + secret);
    assert.deepEqual(JSON.parse(init.body), { moduleSessionId: "mod_one", entitlementLeaseId: "lea_one", revocationVersion: 1 });
    return new Response(JSON.stringify(response()), { status: 200 });
  } });
  assert.deepEqual(result, response());
  for (const [status, error, expected] of [[401, "MODULE_SERVICE_UNAUTHENTICATED", 503], [503, "RENEWAL_DISABLED", 503], [403, "RENEWAL_DENIED", 403], [401, "PRODUCT_SESSION_INVALID", 401]]) {
    await assert.rejects(requestFacilitatorRenewal(session, { portal, secret, fetchImpl: async () => new Response(JSON.stringify({ error }), { status }) }), err => err.status === expected);
  }
  await assert.rejects(requestFacilitatorRenewal(session, { portal: "http://insecure.example.test", secret, fetchImpl: async () => { throw Error("must not reach transport"); } }), /RENEWAL_CONFIGURATION/);
});
