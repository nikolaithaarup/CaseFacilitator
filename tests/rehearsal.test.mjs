import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { Client } from "pg";
import {
  bindReview, endpoint, inspectReview, readReview, reviewStore, revokeReview,
} from "../api/_lib/workflow.mjs";

const url = new URL(process.env.CF_REHEARSAL_DATABASE_URL || "");
assert.equal(process.env.CF_REHEARSAL_TEST, "true");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/cf_rehearsal");
assert.equal(url.search, "");
assert.ok(!process.env.VERCEL && !process.env.VERCEL_ENV);
const setup = { caseId: "MED_v3_008_APOPLEKSI_FAST_POS", hlrMode: "ALS", vitals: { bs: 4.2 } };
const headers = { "content-type": "application/json", "x-cf-app": "simulation-v1" };

test("a missing or unrelated preview database cannot fall back to Firebase or memory", async () => {
  let calls = 0;
  const forbidden = () => { calls++; throw Error("Real services forbidden"); };
  try {
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_GIT_COMMIT_REF = "review/cf-2027-simulation-workflow";
    for (const uri of ["", "postgres://user:pass@unrelated.invalid/cf_rehearsal",
      "postgres://user:pass@invalid.neon.tech/not_rehearsal", url.href]) {
      process.env.CF_REHEARSAL_DATABASE_URL = uri;
      const response = { setHeader() {}, end() {} };
      await endpoint({ body: {}, method: "POST", headers }, response, { admin: forbidden, decodeSession: forbidden });
      assert.equal(response.statusCode, 503);
    }
    assert.equal(calls, 0);
  } finally {
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_GIT_COMMIT_REF;
    process.env.CF_REHEARSAL_DATABASE_URL = url.href;
  }
});

test("cold process, concurrent claims, delivery leases, reassignment, revocation and archive", async () => {
  const db = new Client({ connectionString: url.href });
  await db.connect();
  try { await db.query(await readFile("scripts/rehearsal.sql", "utf8")); }
  finally { await db.end(); }

  const sessionId = randomUUID();
  const lead = { cookie: "cf_rehearsal=" + randomBytes(32).toString("hex") };
  const monitor = { "x-cf-device": randomUUID() };
  async function send(auth, body, expected = 200) {
    const res = { statusCode: 200, setHeader() {}, end(text) { this.data = JSON.parse(text); } };
    await endpoint({ headers: { ...headers, ...auth }, method: "POST", body }, res, {}, { store: reviewStore() });
    assert.equal(res.statusCode, expected, res.data.message);
    return res.data;
  }
  const created = await send(lead, { eventId: sessionId, command: { type: "create", setup } });
  const patientId = created.session.patientId;
  const cold = execFileSync(process.execPath, ["--input-type=module", "-e",
    'import {readReview} from "./api/_lib/workflow.mjs"; console.log((await readReview(process.argv[1])).run.core.fictionalPatientId)',
    sessionId], { encoding: "utf8" });
  assert.equal(cold.trim(), patientId);
  await send({}, { sessionId }, 403);
  const instructor = async command => {
    const { session } = await send(lead, { sessionId });
    return send(lead, { sessionId, patientId, actor: created.uid, revision: session.revision, eventId: randomUUID(), command });
  };
  const { invite } = await instructor({ type: "invite", role: "MONITOR_DEVICE" });
  const join = { sessionId, eventId: randomUUID(), command: { type: "join", token: invite.url.split("#")[1] } };
  const joins = await Promise.all([send(monitor, join), send(monitor, join)]);
  assert.deepEqual(joins.map(j => j.ack.status).sort(), ["ACCEPTED", "DUPLICATE"]);
  await send({ "x-cf-device": randomUUID() }, { ...join, eventId: randomUUID() }, 403);
  const binding = {
    exerciseId: sessionId, sourceDeviceId: joins[0].uid, expectedLeadUid: created.uid,
    sessionExternalId: "SIM-session", incidentExternalId: "SIM-incident", unitExternalId: "A1",
    patientExternalId: "SIM-patient-1", assignmentVersion: 1, expiresAt: Date.now() + 60_000,
  };
  await assert.rejects(bindReview({ ...binding, expectedLeadUid: "another" }), { status: 403 });
  await assert.rejects(bindReview({ ...binding, sourceDeviceId: created.uid }), { status: 403 });
  await bindReview(binding);
  await instructor({ type: "ready" });
  await instructor({ type: "start" });
  async function device(command) {
    const { session } = await send(monitor, { sessionId });
    return send(monitor, { sessionId, patientId, actor: joins[0].uid, revision: session.revision,
      eventId: randomUUID(), command: { type: "device", command } });
  }
  async function capture() {
    const { ack } = await device({ op: "measure", kind: "BS" });
    await wait(2900);
    await device({ op: "finish", operationId: ack.eventId });
  }
  await device({ op: "power", on: true });
  await capture();
  const emitted = [];
  const transport = async event => {
    emitted.push(event);
    if (emitted.length === 1) throw Error("Synthetic ACK loss after commit");
    return { status: "DUPLICATE", schemaVersion: "1.0", correlationId: event.eventId };
  };
  await Promise.all([reviewStore(transport).deliver(sessionId), reviewStore(transport).deliver(sessionId)]);
  assert.equal(emitted.length, 1);
  assert.equal((await inspectReview(sessionId)).pending, 1);
  await wait(1100);
  await reviewStore(transport).deliver(sessionId);
  assert.deepEqual(emitted[0], emitted[1]);
  assert.equal(emitted[0].value, 4.2);
  assert.deepEqual(await inspectReview(sessionId), { received: 1, failed: 0, pending: 0, duplicates: 1 });
  await capture();
  const next = { ...binding, assignmentVersion: 2, patientExternalId: "SIM-patient-2" };
  await bindReview(next);
  await assert.rejects(revokeReview(sessionId, 1), { status: 409 });
  await reviewStore(transport).deliver(sessionId);
  assert.equal(emitted.length, 2);
  assert.equal((await inspectReview(sessionId)).failed, 1);
  await capture();
  await revokeReview(sessionId, 2);
  await assert.rejects(bindReview(next), { status: 409 });
  await reviewStore(transport).deliver(sessionId);
  assert.equal(emitted.length, 2);
  assert.equal((await inspectReview(sessionId)).failed, 2);
  await instructor({ type: "finish" });
  await instructor({ type: "archive" });
  assert.equal((await readReview(sessionId)).run.core.lifecycle, "ARCHIVED");
  assert.equal((await send(lead, {})).history[0].sessionId, sessionId);
  assert.deepEqual((await send({}, {})).history, []);
});
