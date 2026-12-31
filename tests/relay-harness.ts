/** Synthetic PPJ service double. It exercises ownership boundaries, not PPJ persistence. */
import { isDeepStrictEqual } from "node:util";
import type { DocumentReference } from "firebase-admin/firestore";
import type { Receipt, RelayTransport } from "../server/relay";
import { matchesAssignment, validLink, type ExerciseScope, type RelayLink, type Observation } from "../server/relayProjection";

interface Route {
  link: RelayLink;
  assigned: boolean;
  reciprocalUnit: string | null;
  attachedTo: string | null;
}

type Historical = {
  event: Observation;
  kind: "device" | "trace" | "vital";
  destination: "draft" | "patient";
};

export function testPpj() {
  const routes = new Map<string, Route>();
  const records = new Map<string, Historical>();
  function route(id: string) {
    const current = routes.get(id);
    if (!current) throw new Error("Missing synthetic mapping");
    return current;
  }
  const service = {
    offline: false,
    loseNextResponse: false,
    async bind(
      root: DocumentReference,
      scope: ExerciseScope & { sourceDeviceId: string },
      patient: string | null = null,
    ) {
      if (!/^(127\.0\.0\.1|localhost):[0-9]+$/.test(process.env.FIRESTORE_EMULATOR_HOST || ""))
        throw new Error("Synthetic relay requires loopback emulator");
      const now = Date.now();
      const link: RelayLink = {
        ...scope, schemaVersion: "1.0", fictional: true, active: true,
        exerciseId: root.id, sessionExternalId: "SIM-session", incidentExternalId: "SIM-incident",
        unitExternalId: "A1", patientExternalId: patient,
        assignmentVersion: (routes.get(root.id)?.link.assignmentVersion ?? 0) + 1,
        validFrom: now - 1_000, expiresAt: now + 60 * 60_000,
      };
      if (!validLink(link, root.id, now)) throw new Error("Bad synthetic mapping");
      await root.collection("ppj").doc("link").set(link);
      routes.set(root.id, {
        link, assigned: true, reciprocalUnit: patient ? "A1" : null,
        attachedTo: routes.get(root.id)?.attachedTo ?? null,
      });
    },
    // Model a PPJ-side reassignment that has not propagated to CF yet.
    revoke(id: string) { route(id).assigned = false; },
    breakReciprocity(id: string) { route(id).reciprocalUnit = "A2"; },
    attachDraft(id: string, patient: string) {
      const current = route(id);
      if (!current.assigned || current.reciprocalUnit !== current.link.unitExternalId
          || current.link.patientExternalId !== patient || (current.attachedTo && current.attachedTo !== patient))
        throw new Error("Draft assignment conflict");
      current.attachedTo = patient; // link only, no mutation or copy of past measurements
    },
    history: () => structuredClone([...records.values()]),
    received: () => service.history().map(item => item.event),
    transport: (async (observation): Promise<Receipt> => {
      if (service.offline) throw new Error("Synthetic outage");
      const exerciseId = observation.metadata.exerciseId;
      const current = routes.get(exerciseId);
      const response = (status: Receipt["status"]): Receipt => ({
        schemaVersion: "1.0", correlationId: observation.eventId, status,
      });
      if (!current?.assigned || !validLink(current.link, exerciseId, Date.now())
          || !matchesAssignment(current.link, observation)
          || (current.link.patientExternalId && current.reciprocalUnit !== current.link.unitExternalId)
          || (!current.link.patientExternalId && current.attachedTo))
        return response("REJECTED");
      const id = [exerciseId, observation.deviceExternalId, observation.eventId].join("/");
      const prior = records.get(id);
      if (prior) return response(isDeepStrictEqual(prior.event, observation) ? "DUPLICATE" : "CONFLICT");
      records.set(id, {
        event: structuredClone(observation),
        destination: observation.patientExternalId ? "patient" : "draft",
        kind: observation.observationType === "SHOCK" ? "device"
          : observation.observationType === "ECG_12_LEAD_ACQUIRED" ? "trace" : "vital",
      });
      if (service.loseNextResponse) {
        service.loseNextResponse = false;
        throw new Error("Simulated outage after PPJ commit");
      }
      return response("ACCEPTED");
    }) as RelayTransport,
  };
  return service;
}
