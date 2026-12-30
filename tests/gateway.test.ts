import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { gateway, guestIdentity, type Identity, type RequestBody } from "../server/gateway";
import { createAuthorizer } from "../server/identity";
import { endpoint } from "../server/endpoint";
import { firestoreStore, type Storage } from "../server/storage";
import { catalogue } from "../server/scenarios";
import type { FacilitatorBridgeSession } from "../src/services/portalBridge";
import type { Command, Role, Setup } from "../src/workflow/types";
import type { DeviceCommand } from "../src/monitor/device";
import { testPpj } from "./relay-harness";

assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^(127\.0\.0\.1|localhost):[0-9]+$/);
const app = initializeApp({ projectId: "demo-synapse-facilitator" }, "gateway-test");
const db = getFirestore(app);
after(() => deleteApp(app));
const staff = { organisationId: "SIM-organisation", trainingSessionId: "SIM-training" };
const scenario: Setup = {
  caseId: "MED_v3_008_APOPLEKSI_FAST_POS", hlrMode: "ALS", rhythm: "SINUS",
  vitals: { hr: 72, bs: 0 },
  transitionIds: ["S0_D_BGL_CHECK_S_GOOD", "S0_D_NEURO_EXAM_STROKE_S_GOOD"],
};

interface Actor extends Identity { session?: FacilitatorBridgeSession }
const grant = (actor: Actor) => db.doc("facilitatorAccessGrants/" + actor.uid);

async function instructor(authorisedRole = "INSTRUCTOR_LEAD"): Promise<Actor> {
  const uid = "fac_" + randomUUID();
  const expires = Date.now() + 3600_000;
  const entitlement = { ...staff, subjectType: "STAFF", subjectId: "SIM-" + uid };
  const binding = { facilitatorSessionId: staff.trainingSessionId, revocationVersion: 1, accessBinding: randomUUID() };
  const session: FacilitatorBridgeSession = {
    ...binding, descriptor: { entitlement }, firebaseUid: uid,
    leaseExpiresAt: new Date(expires).toISOString(), status: "ACTIVE",
  };
  const identity = { uid, staff, session };
  await grant(identity).set({
    ...entitlement, ...binding, active: true, capability: "INSTRUCTOR",
    authorisedRole, leaseExpiresAt: Timestamp.fromMillis(expires),
  });
  return identity;
}

async function classroom(setup: Setup = scenario, connected = false) {
  const lead = await instructor();
  const id = randomUUID();
  const root = db.doc("simulationSessions/" + id);
  const ppj = testPpj();
  const store = firestoreStore(db, connected ? ppj.transport : undefined);
  let now = Date.now();
  let revision = 0;
  let patientId: string;
  async function send(actor: Actor, request: RequestBody, storage = store) {
    const result = await gateway(storage, actor, request, createAuthorizer(actor, actor.session), () => now);
    if (result.session) {
      patientId = result.session.patientId;
      revision = result.session.revision;
    }
    return result;
  }
  const created = await send(lead, { eventId: id, command: { type: "create", setup } });
  function message(actor: Actor, command: Command): RequestBody {
    return { sessionId: id, patientId, revision, actor: actor.uid, eventId: randomUUID(), command };
  }
  const act = (actor: Actor, command: Command) => send(actor, message(actor, command));
  const leadAct = (command: Command) => act(lead, command);
  const device = (actor: Actor, command: DeviceCommand) => act(actor, { type: "device", command });
  const read = (actor = lead) => send(actor, { sessionId: id });
  const join = (actor: Actor, token: string) => send(actor, {
    sessionId: id, eventId: randomUUID(), command: { type: "join", token },
  });
  async function invite(role: Exclude<Role, "INSTRUCTOR_LEAD">) {
    return (await leadAct({ type: "invite", role })).invite!.url.split("#")[1];
  }
  async function admit(role: Exclude<Role, "INSTRUCTOR_LEAD">) {
    const actor = role === "INSTRUCTOR_ASSISTANT" ? await instructor(role) : guestIdentity(randomUUID(), id);
    const token = await invite(role);
    const result = await join(actor, token);
    assert.equal(result.role, role);
    return actor;
  }
  async function start() {
    await leadAct({ type: "ready" });
    return leadAct({ type: "start" });
  }
  return {
    id, lead, root, ppj, store, send, created, message, act, leadAct, device, read, join, invite, admit, start,
    advance: (elapsed: number) => { now += elapsed; },
  };
}

test("aborted writes roll back start and receipt, lost responses replay once, server time survives background and pause", async () => {
  const c = await classroom();
  assert.equal(c.created.session?.status, "PREPARING");
  await assert.rejects(c.leadAct({ type: "start" }), { status: 409 });
  await c.leadAct({ type: "ready" });
  const start = c.message(c.lead, { type: "start" });
  const interrupted: Storage = {
    run: work => c.store.run(async tx => { await work(tx); throw new Error("SIM interrupted commit"); }),
  };
  await assert.rejects(c.send(c.lead, start, interrupted), /interrupted commit/);
  assert.equal((await c.read()).session?.status, "OPEN");
  assert.equal((await c.root.collection("acknowledgements").doc(start.eventId!).get()).exists, false);
  await c.send(c.lead, start); // response deliberately ignored
  c.advance(123456);
  const retry = await c.send(c.lead, start);
  assert.equal(retry.ack?.status, "DUPLICATE");
  assert.equal(retry.session?.elapsedMs, 123456);
  assert.equal(retry.session?.events.filter(e => e.eventId === start.eventId).length, 1);
  await c.leadAct({ type: "pause" });
  c.advance(90_000);
  assert.equal((await c.read()).session?.elapsedMs, 123456);
  await c.leadAct({ type: "resume" });
  c.advance(2000);
  assert.equal((await c.leadAct({ type: "finish" })).session?.elapsedMs, 125456);
  await assert.rejects(c.leadAct({ type: "resume" }), { status: 409 });
  await c.leadAct({ type: "archive" });
  assert.equal((await c.send(c.lead, {})).history[0].status, "ARCHIVED");
  assert.deepEqual((await c.send(await instructor(), {})).history, []);
  await assert.rejects(c.leadAct({ type: "start" }), { status: 409 });
  assert.equal((await db.doc("sessions/" + c.id).get()).exists, false);
});

test("the same Portal UID cannot list another training session or organisation", async () => {
  const c = await classroom();
  const previous = c.lead.session!;
  for (const scope of [{ ...staff, trainingSessionId: "SIM-new" }, { ...staff, organisationId: "SIM-other" }]) {
    const entitlement = { ...previous.descriptor.entitlement, ...scope };
    const session = { ...previous, facilitatorSessionId: scope.trainingSessionId, descriptor: { entitlement } };
    const next = { ...c.lead, staff: scope, session };
    await grant(next).update({ ...scope, facilitatorSessionId: scope.trainingSessionId });
    assert.deepEqual((await c.send(next, {})).history, []);
    await assert.rejects(c.read(next), { status: 403 });
  }
});

test("renewing a revoked lead grant never revives older guest access or tickets", async () => {
  const c = await classroom();
  const monitor = await c.admit("MONITOR_DEVICE");
  const ticket = await c.invite("LEARNER_UNIT");
  await grant(c.lead).update({ revocationVersion: 2 });
  await assert.rejects(c.read(monitor), { status: 403 });
  await assert.rejects(c.join(guestIdentity(randomUUID(), c.id), ticket), { status: 403 });
  const renewed = { ...c.lead, session: { ...c.lead.session!, revocationVersion: 2 } };
  assert.equal((await c.read(renewed)).session?.sessionId, c.id);
});

test("Portal scope, single-use invitations, revocation, expired leases and role changes fail closed", async () => {
  const c = await classroom();
  const assistant = await c.admit("INSTRUCTOR_ASSISTANT");
  await assert.rejects(c.send(assistant, {
    eventId: randomUUID(), command: { type: "create", setup: scenario },
  }), { status: 403 });
  const monitor = guestIdentity(randomUUID(), c.id);
  const outsider = guestIdentity(randomUUID(), c.id);
  const token = await c.invite("MONITOR_DEVICE");
  await assert.rejects(c.join(await instructor(), token), { status: 403 });
  await c.join(monitor, token);
  await assert.rejects(c.join(outsider, token), { status: 403 });
  await assert.rejects(c.read(outsider), { status: 403 });
  await assert.rejects(c.send(monitor, {}), { status: 403 });
  await assert.rejects(c.read({ ...c.lead, staff: { ...staff, organisationId: "SIM-wrong" } }));
  await assert.rejects(c.read({ ...c.lead, staff: { ...staff, trainingSessionId: "SIM-wrong" } }));
  await assert.rejects(c.read({ ...c.lead, session: { ...c.lead.session!, accessBinding: "wrong" } }));
  const expired = await c.invite("LEARNER_UNIT");
  c.advance(10 * 60_000);
  await assert.rejects(c.join(outsider, expired), { status: 403 });
  await c.start();
  await assert.rejects(c.act(assistant, { type: "finish" }), { status: 403 });
  await assert.rejects(c.act(assistant, { type: "adjust", vitals: { hr: 92 } }), { status: 403 });
  await c.act(assistant, { type: "action", actionId: "D_PUPILS" });
  await c.leadAct({ type: "revoke", uid: monitor.uid });
  await assert.rejects(c.read(monitor), { status: 403 });
  await assert.rejects(c.join(monitor, await c.invite("LEARNER_UNIT")), { status: 403 });
  await grant(assistant).update({ authorisedRole: "LEARNER_UNIT" });
  await assert.rejects(c.read(assistant), { status: 403 });
  await grant(assistant).update({ active: false, authorisedRole: "INSTRUCTOR_ASSISTANT" });
  await assert.rejects(c.read(assistant));
  await grant(c.lead).update({ authorisedRole: "INSTRUCTOR_ASSISTANT" });
  await assert.rejects(c.leadAct({ type: "finish" }));
  await grant(c.lead).update({ authorisedRole: "INSTRUCTOR_LEAD", revocationVersion: 2 });
  await assert.rejects(c.read());
  await grant(c.lead).update({ revocationVersion: 1, leaseExpiresAt: Timestamp.fromMillis(Date.now() - 1) });
  await assert.rejects(c.read());
});

test("learner actions evolve exactly once, stale or wrong-scope actions are rejected, assessment stays separate", async () => {
  const c = await classroom();
  const learner = await c.admit("LEARNER_UNIT");
  const monitor = await c.admit("MONITOR_DEVICE");
  await c.start();
  const action = c.message(learner, { type: "action", actionId: "D_NEURO_EXAM_STROKE" });
  await assert.rejects(c.send(learner, { ...action, actor: c.lead.uid }), { status: 403 });
  await assert.rejects(c.send(learner, { ...action, patientId: "fictional-wrong" }), { status: 403 });
  await assert.rejects(c.act(learner, { type: "progress", stateId: "S_GOOD" }), { status: 403 });
  await assert.rejects(c.device(learner, { op: "power", on: true }), { status: 403 });
  await assert.rejects(c.act(monitor, { type: "action", actionId: "D_NEURO_EXAM_STROKE" }), { status: 403 });
  await c.send(learner, action);
  assert.equal((await c.send(learner, action)).ack?.status, "DUPLICATE");
  await assert.rejects(c.send(learner, { ...action, eventId: randomUUID() }), { status: 409 });
  await assert.rejects(c.send(learner, { ...action, command: { type: "action", actionId: "D_PUPILS" } }), { status: 409 });
  const current = (await c.read()).session!;
  assert.equal(current.patient?.id, "S_GOOD");
  assert.equal(current.events.filter(e => e.eventId === action.eventId).length, 1);
  const assessment = await c.leadAct({
    type: "assess", actionId: current.scenario!.expectedActions[0].actionId, assessment: "discuss",
  });
  const assessed = assessment.ack!.eventId;
  await c.leadAct({ type: "correct", eventId: assessed });
  await assert.rejects(c.leadAct({ type: "correct", eventId: assessed }), { status: 409 });
  assert.equal((await c.read()).session?.events.filter(e => e.corrects === assessed).length, 1);
  for (const actor of [learner, monitor]) {
    const view = await c.read(actor);
    assert.deepEqual(view.catalogue, []);
    assert.deepEqual(view.history, []);
    assert.equal(view.session?.caseId, "");
    assert.ok(view.session?.events.every(e => e.uid === actor.uid));
    assert.doesNotMatch(JSON.stringify(view),
      /APOPLEKSI|S_GOOD|S_BAD|SINUS|expectedActions|feedbackToFacilitator|diagnosis|assessment|states"|transitions|trigger|patientInfo|extraInfo/i);
  }
  const other = await classroom();
  await assert.rejects(c.send(learner, { ...action, sessionId: other.id }), { status: 403 });
});

test("monitor acquisition evolves the authorised case once and sends exactly the frozen zero to a PPJ draft", async () => {
  const c = await classroom(scenario, true);
  const monitor = await c.admit("MONITOR_DEVICE");
  await c.ppj.bind(c.root, {
    ...staff, sourceDeviceId: monitor.uid, fictionalPatientId: c.created.session!.patientId,
  });
  await c.start();
  await c.device(monitor, { op: "power", on: true });
  const result = await c.device(monitor, { op: "measure", kind: "BS" });
  const operationId = result.ack!.eventId;
  await assert.rejects(c.device(monitor, { op: "finish", operationId }), { status: 409 });
  c.advance(5000);
  const request = c.message(monitor, { type: "device", command: { op: "finish", operationId } });
  const answer = await c.send(monitor, request);
  const frozen = answer.session?.monitor?.captures.BS;
  assert.equal(frozen?.values.bs, 0);
  assert.equal(frozen?.id, request.eventId);
  assert.equal((await c.send(monitor, request)).ack?.status, "DUPLICATE");
  const lead = (await c.read()).session!;
  const rows = lead.events.filter(e => e.eventId === request.eventId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].values?.bs, 0);
  assert.equal(rows[0].createdAt, frozen?.at);
  assert.equal(lead.patient?.id, "S_GOOD");
  assert.notEqual(lead.patient?.vitals.bs, 0);
  assert.equal(lead.relay.received, 1);
  const [delivered] = c.ppj.received();
  assert.equal(c.ppj.history()[0].destination, "draft");
  assert.equal(delivered.metadata.captureId, frozen?.id);
  assert.equal(delivered.value, 0);
  assert.equal(Date.parse(delivered.measuredAt), frozen?.at);
  assert.equal(delivered.sequenceNumber, rows[0].revision);
  assert.doesNotMatch(JSON.stringify(delivered), /APOPLEKSI|S_GOOD|S_BAD|SINUS|diagnosis|trigger|patientInfo|extraInfo/i);
});

test("12-lead stays frozen on reconnect, cancelled and invalidated callbacks cannot complete", async () => {
  const c = await classroom();
  const monitor = await c.admit("MONITOR_DEVICE");
  await c.start();
  const send = (command: DeviceCommand) => c.device(monitor, command);
  await send({ op: "power", on: true });
  const ecg = await send({ op: "measure", kind: "EKG12" });
  c.advance(12_000);
  const answer = await send({ op: "finish", operationId: ecg.ack!.eventId });
  const strip = answer.session?.monitor?.captures.EKG12;
  assert.equal(strip?.trace?.rate, 72);
  await c.leadAct({ type: "adjust", rhythm: "VF" });
  const view = (await c.read(monitor)).session!.monitor!;
  assert.deepEqual(view.captures.EKG12, strip);
  assert.notDeepEqual(view.live.trace, strip?.trace);
  assert.doesNotMatch(JSON.stringify(view), /SINUS|VF|rhythmKey|ekgKey/);
  const record = (await c.root.collection("events").doc(strip!.id).get()).data()!;
  assert.equal(record.capture.rawPayload.traceId, strip?.id);
  assert.deepEqual(record.capture.rawPayload.trace, strip?.trace);
  const interrupted = await send({ op: "measure", kind: "NIBP" });
  await c.leadAct({ type: "pause" });
  c.advance(5_000);
  await c.leadAct({ type: "resume" });
  await assert.rejects(send({ op: "finish", operationId: interrupted.ack!.eventId }), { status: 409 });
  const pending = await send({ op: "measure", kind: "EKG12" });
  await send({ op: "power", on: false });
  c.advance(12_000);
  await assert.rejects(send({ op: "finish", operationId: pending.ack!.eventId }), { status: 409 });
  const after = await c.read();
  assert.equal(after.session?.events.filter(e => e.trace).length, 1);
  assert.deepEqual(after.session?.events.find(e => e.trace)?.trace, strip?.trace);
});

test("charge can be cancelled midway, shock belongs to one device and cannot be consumed twice or after closure", async () => {
  const c = await classroom();
  const monitor = await c.admit("MONITOR_DEVICE");
  const other = await c.admit("MONITOR_DEVICE");
  const unused = await c.invite("LEARNER_UNIT");
  const started = await c.start();
  const send = (command: DeviceCommand) => c.device(monitor, command);
  await send({ op: "power", on: true });
  await c.device(other, { op: "power", on: true });
  const first = (await send({ op: "charge", joules: 100 })).ack!.eventId;
  c.advance(1_000);
  assert.equal((await send({ op: "cancel", operationId: first })).session?.monitor?.phase, "discharged");
  c.advance(2_000);
  await assert.rejects(send({ op: "finish", operationId: first }), { status: 409 });
  const operationId = (await send({ op: "charge", joules: 100 })).ack!.eventId;
  c.advance(3_000);
  await send({ op: "finish", operationId });
  const shock: DeviceCommand = { op: "shock", operationId };
  await assert.rejects(c.device(other, shock), { status: 409 });
  const request = c.message(monitor, { type: "device", command: shock });
  assert.equal((await c.send(monitor, request)).ack?.status, "ACCEPTED");
  assert.equal((await c.send(monitor, request)).ack?.status, "DUPLICATE");
  await assert.rejects(send(shock), { status: 409 });
  const patient = await c.read();
  assert.deepEqual(patient.session?.patient, started.session?.patient);
  assert.equal(patient.session?.events.filter(e => e.actionId === "DEFIB_SHOCK").length, 1);
  const last = await send({ op: "charge", joules: 100 });
  await c.leadAct({ type: "finish" });
  c.advance(3_000);
  await assert.rejects(send({ op: "finish", operationId: last.ack!.eventId }), { status: 409 });
  await assert.rejects(c.join(guestIdentity(randomUUID(), c.id), unused), { status: 403 });
  assert.equal((await c.read(monitor)).session?.monitor?.phase, "off");
});

test("BLS constraints and supported ALS registration are enforced on the server", async () => {
  const caseId = catalogue.find(s => s.category === "HLR")!.id;
  for (const hlrMode of ["BLS", "ALS"] as const) {
    const c = await classroom({ caseId, hlrMode });
    const learner = await c.admit("LEARNER_UNIT");
    await c.start();
    const res = c.act(learner, { type: "action", actionId: "CPR_IV_IO" });
    if (hlrMode === "BLS") await assert.rejects(res, { status: 403 });
    else assert.equal((await res).ack?.status, "ACCEPTED");
    assert.equal((await c.read()).session?.hlrMode, hlrMode);
    await grant(c.lead).update({ active: false });
    await assert.rejects(c.read(learner), { status: 403 });
  }
});

test("HTTP boundary requires explicit activation, same-origin app headers and a verified Portal grant", async () => {
  const c = await classroom();
  const prior = process.env.CF_CANONICAL_ENABLED;
  let product = "FACILITATOR";
  // The bridge's decoded-session seam is injected here. All database checks are real.
  const server = createServer((req, res) => void endpoint(req, res, {
    admin: () => ({ db }),
    decodeSession: request => request.headers.cookie ? { product, session: c.lead.session! } : null,
  }));
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const url = "http://127.0.0.1:" + address.port;
    const post = (body: object, headers: Record<string, string> = {}) => fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-cf-app": "simulation-v1", origin: url, cookie: "simulated=test", ...headers },
      body: JSON.stringify(body),
    });
    const query = { sessionId: c.id };
    delete process.env.CF_CANONICAL_ENABLED;
    assert.equal((await post(query)).status, 503);
    process.env.CF_CANONICAL_ENABLED = "true";
    assert.equal((await post(query, { origin: "https://other.invalid" })).status, 403);
    assert.equal((await post(query, { "x-cf-app": "" })).status, 403);
    assert.equal((await post(query, { cookie: "" })).status, 401);
    assert.equal((await post({ value: "x".repeat(8193) })).status, 413);
    product = "OTHER";
    assert.equal((await post(query)).status, 401);
    product = "FACILITATOR";
    const response = await post(query);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") || "", /no-store/);
    assert.equal((await response.json()).session.sessionId, c.id);
    await grant(c.lead).update({ active: false });
    assert.equal((await post(query)).status, 403);
  } finally {
    if (prior === undefined) delete process.env.CF_CANONICAL_ENABLED;
    else process.env.CF_CANONICAL_ENABLED = prior;
    server.close();
  }
});
