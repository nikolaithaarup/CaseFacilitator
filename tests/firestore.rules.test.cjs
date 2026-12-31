const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { after, before, test } = require("node:test");
const { assertFails, initializeTestEnvironment } = require("@firebase/rules-unit-testing");
const { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc, setLogLevel } = require("firebase/firestore");

const projectId = "demo-synapse-facilitator";
const session = randomUUID();
const base = "simulationSessions/" + session;
const lead = "SIM-lead-" + session;
const paths = [
  base, base + "/instructorTruth/current", base + "/members/" + lead,
  base + "/acknowledgements/event", base + "/events/event",
  base + "/invitations/secret", base + "/corrections/event", base + "/presence/" + lead,
  base + "/ppj/link", base + "/ppjOutbox/event", base + "/learnerProjection/answer",
  base + "/monitorObservations/forged", base + "/facilitatorCommands/forged",
  "facilitatorAccessGrants/" + lead, "simulationHistory/" + lead + "/exercises/" + session,
  "simulationCases/hidden", "cases_v3/hidden", "sessions/" + session, "users/" + lead + "/runs/old",
  "unrecognised/path",
];
let environment;
before(async () => {
  setLogLevel("error");
  environment = await initializeTestEnvironment({
    projectId, firestore: { rules: fs.readFileSync(path.resolve(__dirname, "../firestore.rules"), "utf8") },
  });
  await environment.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all(paths.map(p => setDoc(doc(db, p), { fictional: true, sessionId: session })));
  });
});
after(async () => environment?.cleanup());

for (const uid of [null, "SIM-learner", "SIM-monitor", "SIM-assistant", lead]) {
  test("direct reads, lists, writes and role promotion denied for " + (uid || "unauthenticated"), async () => {
    const db = (uid ? environment.authenticatedContext(uid, {
      facilitatorConnected: true, facilitatorSessionId: session, facilitatorRole: "INSTRUCTOR_LEAD",
      firebase: { sign_in_provider: "custom" },
    }) : environment.unauthenticatedContext()).firestore();
    await Promise.all(paths.map(p => assertFails(getDoc(doc(db, p)))));
    await assertFails(getDocs(collection(db, base + "/events")));
    await assertFails(setDoc(doc(db, "simulationSessions/" + randomUUID()), { leadInstructorUid: uid }));
    await assertFails(setDoc(doc(db, base + "/members/" + (uid || "anon")), { uid, active: true, role: "INSTRUCTOR_LEAD" }));
    await assertFails(setDoc(doc(db, base + "/events/" + randomUUID()), { fictional: true, actionId: "DEFIB_SHOCK" }));
    await assertFails(setDoc(doc(db, base + "/monitorObservations/" + randomUUID()), { fictional: true }));
    await assertFails(setDoc(doc(db, base + "/ppj/link"), { active: true, patientExternalId: "SIM-forged" }));
    await assertFails(updateDoc(doc(db, base), { status: "ACTIVE" }));
    await assertFails(deleteDoc(doc(db, base + "/events/event")));
  });
}
