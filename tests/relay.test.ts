import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { buildCanonicalDeviceEvent, type FacilitatorDefibEventType } from "../src/integrations/deviceEvents";
import { authenticatedTransport, flushRelay, readRelay, relayStatus, stageRelay } from "../server/relay";
import { projectCapture, type RelayLink } from "../server/relayProjection";
import { testPpj } from "./relay-harness";
import golden from "./relay-v1.json";

assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^(127\.0\.0\.1|localhost):[0-9]+$/);
const app = initializeApp({ projectId: "demo-synapse-facilitator" }, "relay-test");
const db = getFirestore(app);
after(() => deleteApp(app));

const scope = {
  organisationId: "SIM-org", trainingSessionId: "SIM-training",
  fictionalPatientId: "SIM-fictional-patient", sourceDeviceId: "SIM-monitor",
};

test("CF v1 produces exact PPJ 1.0 vectors, including immutable ECG identity and non-vital shock", () => {
  const cases: [FacilitatorDefibEventType, Record<string, unknown>][] = [
    ["DEFIB_SAT", { spo2: 94, hr: 82, hidden: "must never cross" }],
    ["DEFIB_NIBP", { btSys: 120, btDia: 78 }],
    ["DEFIB_ETCO2", { etco2: 0, rr: 13 }],
    ["DEFIB_TEMP", { temp: 37.1 }],
    ["DEFIB_BS", { bs: 5.2 }],
    ["DEFIB_EKG12", { traceId: "SIM-strip-1", rhythmKey: "PRIVATE", trace: { private: true } }],
    ["DEFIB_SHOCK", { joules: 100 }],
  ];
  const actual = cases.flatMap(([type, payload], i) => {
    const n = i + 1;
    const time = 1770000000000 + n * 1000;
    const link: RelayLink = {
      ...scope, schemaVersion: "1.0", fictional: true, active: true,
      exerciseId: "SIM-exercise", sessionExternalId: "SIM-session", incidentExternalId: "SIM-incident",
      unitExternalId: "A1", patientExternalId: i ? "SIM-patient" : null, assignmentVersion: i ? 2 : 1,
      validFrom: time - 1000, expiresAt: time + 1000,
    };
    const event = buildCanonicalDeviceEvent({
      type, payload, eventId: `capture-${n}`, sourceDeviceId: scope.sourceDeviceId,
      sessionId: link.exerciseId, measuredAtEpochMs: time, generatedAtEpochMs: time,
    });
    assert.throws(() => projectCapture({ ...link, sourceDeviceId: "other" }, event, n));
    assert.throws(() => projectCapture({ ...link, exerciseId: "other" }, event, n));
    assert.throws(() => projectCapture({ ...link, expiresAt: time }, event, n));
    return projectCapture(link, event, n);
  });
  assert.deepEqual(actual, golden);
  assert.throws(() => authenticatedTransport("http://example.invalid", "x".repeat(32)));
  assert.throws(() => authenticatedTransport("https://example.invalid", ""));
});

async function setup() {
  const root = db.collection("simulationSessions").doc(randomUUID());
  const truth = root.collection("instructorTruth").doc("current");
  await truth.set({
    trainingSessionId: scope.trainingSessionId,
    core: {
      organisationId: scope.organisationId, fictionalPatientId: scope.fictionalPatientId,
      sessionId: root.id, fictional: true, lifecycle: "ACTIVE",
      members: { [scope.sourceDeviceId]: { uid: scope.sourceDeviceId, role: "MONITOR_DEVICE", active: true } },
    },
  });
  const ppj = testPpj();
  const outbox = root.collection("ppjOutbox");
  let revision = 0;
  async function capture(type: FacilitatorDefibEventType, payload: Record<string, unknown>, at = Date.now()) {
    const event = buildCanonicalDeviceEvent({
      sessionId: root.id, sourceDeviceId: scope.sourceDeviceId, eventId: randomUUID(),
      type, payload, measuredAtEpochMs: at, generatedAtEpochMs: at,
    });
    const sequence = ++revision;
    await db.runTransaction(async tx => {
      const link = await readRelay(tx, root, scope);
      tx.create(root.collection("events").doc(event.eventId), event);
      stageRelay(tx, root, link, event, sequence);
    });
    return event;
  }
  return { root, truth, ppj, outbox, capture, flush: () => flushRelay(db, root, ppj.transport) };
}

test("pending delivery is blocked by device revocation or exercise closure", async () => {
  for (const change of [{ "core.lifecycle": "FINISHED" }, { "core.members.SIM-monitor.active": false }]) {
    const { ppj, root, truth, flush, capture } = await setup();
    await ppj.bind(root, scope);
    await capture("DEFIB_TEMP", { temp: 37.2 });
    await truth.update(change);
    await flush();
    assert.deepEqual(await relayStatus(root), { connected: false, pending: 0, failed: 1, received: 0 });
    assert.deepEqual(ppj.received(), []);
  }
});

test("standalone acquisitions survive and no monitoring data is replayed retroactively on binding", async () => {
  const { root, ppj, capture, flush } = await setup();
  const event = await capture("DEFIB_SAT", { spo2: 90 });
  assert.ok((await root.collection("events").doc(event.eventId).get()).exists);
  assert.deepEqual(await relayStatus(root), { connected: false, pending: 0, failed: 0, received: 0 });
  await ppj.bind(root, scope);
  for (const field of ["fictionalPatientId", "trainingSessionId", "organisationId"]) {
    assert.equal(await db.runTransaction(tx => readRelay(tx, root, { ...scope, [field]: "other" })), null);
  }
  await capture("DEFIB_NIBP", { btSys: 80, btDia: null });
  await capture("DEFIB_CHARGE", { joules: 200 });
  await capture("DEFIB_ETCO2", { etco2: null, rr: "" });
  await capture("DEFIB_SAT", { spo2: 0, hr: false });
  await flush();
  assert.deepEqual(ppj.received().map(o => [o.observationType, o.value]), [["SPO2", 0]]);
});

test("lost response after commit, concurrent drains and reordered capture preserve idempotency and measurement time", async () => {
  const { root, ppj, outbox, capture, flush } = await setup();
  await ppj.bind(root, scope);
  const event = await capture("DEFIB_SAT", { spo2: 91 });
  const doc = outbox.doc(event.eventId + "-SPO2");
  ppj.loseNextResponse = true;
  // Hold the first request after its durable claim. A simultaneous poll must
  // see it as in-flight rather than claim/send another copy.
  await flushRelay(db, root, async (observation, signal) => {
    await flush();
    assert.equal(ppj.received().length, 0);
    return ppj.transport(observation, signal);
  });
  assert.equal((await relayStatus(root)).pending, 1);
  assert.equal(ppj.received().length, 1);
  const [delivered] = ppj.received();
  const signal = new AbortController().signal;
  assert.equal((await ppj.transport({ ...delivered, emittedAt: "changed" }, signal)).status, "CONFLICT");
  await capture("DEFIB_SHOCK", { joules: 100 }, event.measuredAtEpochMs - 1);
  await doc.update({ nextAt: 0 }); // advance retry without sleeping
  await flush();
  assert.equal((await doc.get()).data()?.receipt.status, "DUPLICATE");
  assert.deepEqual(await relayStatus(root), { connected: true, pending: 0, failed: 0, received: 2 });
  assert.equal(ppj.received().length, 2);
  assert.equal(delivered.measuredAt, new Date(event.measuredAtEpochMs).toISOString());
  assert.equal(ppj.history()[1].kind, "device");
  assert.equal(ppj.history()[0].destination, "draft");
  const history = ppj.history();
  await ppj.bind(root, scope, "SIM-patient");
  ppj.attachDraft(root.id, "SIM-patient");
  ppj.attachDraft(root.id, "SIM-patient");
  await ppj.bind(root, scope, "SIM-patient2");
  assert.throws(() => ppj.attachDraft(root.id, "SIM-patient2"));
  assert.deepEqual(ppj.history(), history);
});

test("late cross-patient sends, nonreciprocal and revoked assignments never reroute", async () => {
  const { root, ppj, capture, flush } = await setup();
  await ppj.bind(root, scope, "SIM-patient");
  await capture("DEFIB_BS", { bs: 4.2 });
  await ppj.bind(root, scope, "SIM-patient2");
  await flush();
  await capture("DEFIB_EKG12", { traceId: "SIM-strip-2" });
  ppj.breakReciprocity(root.id);
  await flush();
  await ppj.bind(root, scope, "SIM-patient2");
  await capture("DEFIB_BS", { bs: 6 });
  ppj.revoke(root.id);
  await flush();
  assert.deepEqual(ppj.received(), []);
  assert.equal((await relayStatus(root)).failed, 3);
});

test("bad values and receipts fail closed, offline delivery backs off then stops", async () => {
  const { root, ppj, outbox, capture, flush } = await setup();
  await ppj.bind(root, scope);
  await capture("DEFIB_SAT", { spo2: 120 });
  await capture("DEFIB_BS", { bs: 5 });
  await flushRelay(db, root, async () => ({ status: "ACCEPTED", schemaVersion: "1.0", correlationId: "other" }));
  const event = await capture("DEFIB_TEMP", { temp: 37.1 });
  const doc = outbox.doc(event.eventId + "-TEMPERATURE");
  ppj.offline = true;
  for (let i = 0; i < 4; i++) {
    const before = Date.now();
    await flush();
    const job = (await doc.get()).data()!;
    assert.equal(job.attempt, i + 1);
    if (i < 3) {
      assert.equal(job.status, "PENDING");
      assert.ok(job.nextAt >= before + 1_000 * 2 ** i);
      await doc.update({ nextAt: 0 });
    }
  }
  ppj.offline = false;
  await flush();
  assert.deepEqual(await relayStatus(root), { connected: true, pending: 0, failed: 3, received: 0 });
  assert.deepEqual(ppj.received(), []);
});
