import { test } from "node:test";
import assert from "node:assert/strict";
import { canProvision, reviewTransport, provision } from "../api/_lib/rehearsal.mjs";
const env = { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "review/cf-2027-simulation-workflow",
  CF_REHEARSAL_RECEIVER: "https://sb-demo.vercel.run/api/observations", CF_REHEARSAL_RELAY_TOKEN: "a".repeat(64),
  CF_REHEARSAL_CONTROL: "b".repeat(64) };
const req = { method: "POST", headers: { authorization: "Bearer " + env.CF_REHEARSAL_CONTROL, "content-type": "application/json" } };
test("Only a server credential on the exact rehearsal preview can control the mapping", () => {
  assert.ok(canProvision(req, env));
  for (const change of [{ VERCEL_ENV: "production" }, { VERCEL_GIT_COMMIT_REF: "main" }]) {
    assert.equal(canProvision(req, { ...env, ...change }), false);
    assert.equal(reviewTransport(Boolean, { ...env, ...change }), undefined);
  }
  for (const change of [{ origin:"https://example.test" }, { "sec-fetch-site":"same-origin" },
    { authorization:"Bearer " + env.CF_REHEARSAL_RELAY_TOKEN }, { authorization: "" }])
    assert.equal(canProvision({ ...req, headers: { ...req.headers, ...change } }, env), false);
  assert.equal(reviewTransport(Boolean, env), true);
  assert.equal(reviewTransport(Boolean, { ...env, CF_REHEARSAL_RECEIVER:"https://example.test/api/observations" }), undefined);
});
test("Synthetic scope expires, is pinned to one exercise owner and rejects stale control", async () => {
  const scope = { exerciseId: "e".repeat(20), expectedLeadUid:"test_" + "1".repeat(40),
    sourceDeviceId:"guest_" + "2".repeat(40), assignmentVersion:2, unitExternalId:"A1", sessionExternalId:"ses_example",
    incidentExternalId:"i", patientExternalId:"p", validFrom:Date.now(), expiresAt:Date.now()+600000 };
  const store = { bindReview: async s => assert.equal(s, scope), readReview:async () => ({
    run:{core:{leadInstructorUid:scope.expectedLeadUid}}, link:scope }), inspectReview:async () => ({ received: 2 }) };
  assert.deepEqual(await provision({ action:"bind", scope }, store), { bound:true });
  assert.deepEqual(await provision({ action:"inspect", scope }, store), { received:2 });
  for (const change of [{ expectedLeadUid: "test_" + "3".repeat(40) }, { assignmentVersion:1 }, { patientExternalId:"q" }])
    await assert.rejects(provision({ action:"inspect",scope:{ ...scope, ...change } }, store));
  await assert.rejects(provision({ action:"bind", scope }, store, scope.validFrom+901000));
});
