import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { applyFacilitatorRenewal } from "../api/_lib/lease-renewal.mjs";
import { requireActiveFacilitatorGrant } from "../api/_lib/bridge.mjs";

test("isolated real Firestore transaction persists renewal, survives replay and rejects revocation or replacement", async () => {
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080" || process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.VERCEL) throw Error("ISOLATED_CF_EMULATOR_REQUIRED");
  const app = initializeApp({ projectId: "demo-synapse-facilitator" }, "staff-lease-rehearsal");
  const db = getFirestore(app), base = Date.now(), iso = (value) => new Date(value).toISOString(), secret = "synthetic-emulator-lease-signing-only";
  const uid = "synthetic-lease-instructor", ref = db.doc("facilitatorAccessGrants/" + uid), timestamp = (value) => Timestamp.fromMillis(value);
  const session = { firebaseUid: uid, facilitatorSessionId: "review-training", accessBinding: "review-binding", revocationVersion: 1, status: "ACTIVE", leaseExpiresAt: iso(base + 60_000),
    descriptor: { contractVersion: "1.0", moduleSessionId: "mod_one", entitlement: {
      id: "lea_one", moduleKey: "FACILITATOR", subjectType: "STAFF", subjectId: "synthetic-staff", organisationId: "synthetic-school", trainingSessionId: "review-training", revocationVersion: 1, status: "ACTIVE", issuedAt: iso(base - 240_000), expiresAt: iso(base + 60_000), allowedCapabilities: ["FACILITATOR_SESSION_CONTROL"],
    } },
  };
  const next = { ...session.descriptor, entitlement: { ...session.descriptor.entitlement, issuedAt: iso(base), expiresAt: iso(base + 300_000) } };
  const signedDescriptor = JSON.stringify(next);
  const response = { descriptor: next, signedDescriptor, descriptorSignature: { algorithm: "HMAC-SHA256", value: createHmac("sha256", secret).update("synapse-facilitator-descriptor-v1\0").update(signedDescriptor).digest("base64url") } };
  const options = { db, session, response, secret, timestamp };
  try {
    await ref.create({ active: true, capability: "INSTRUCTOR", subjectType: "STAFF", subjectId: "synthetic-staff", organisationId: "synthetic-school", trainingSessionId: "review-training", facilitatorSessionId: "review-training", authorisedRole: "INSTRUCTOR_LEAD", revocationVersion: 1, accessBinding: "review-binding", leaseExpiresAt: timestamp(base + 60_000) });
    const [a, b] = await Promise.all([applyFacilitatorRenewal(options), applyFacilitatorRenewal(options)]);
    assert.deepEqual(a, b);
    assert.equal((await ref.get()).get("leaseExpiresAt").toMillis(), base + 300_000);
    assert.equal((await requireActiveFacilitatorGrant(db, a)).ok, true);
    await ref.update({ active: false, revocationVersion: 2 });
    await assert.rejects(applyFacilitatorRenewal(options), /GRANT_REVOKED_OR_EXPIRED/);
    assert.equal((await ref.get()).get("active"), false);
    await ref.update({ active: true, accessBinding: "new-launch", revocationVersion: 3 });
    await assert.rejects(applyFacilitatorRenewal(options), /GRANT_REVOKED_OR_EXPIRED/);
    assert.equal((await ref.get()).get("accessBinding"), "new-launch");
  } finally {
    await ref.delete();
    await deleteApp(app);
  }
});
