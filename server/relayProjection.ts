import type { CanonicalDeviceEvent } from "../src/integrations/deviceEvents";

export interface ExerciseScope {
  organisationId: string;
  trainingSessionId: string;
  fictionalPatientId: string;
}

/** Backend-provisioned grant. Never accepted from a client or a join URL. */
export interface RelayLink extends ExerciseScope {
  schemaVersion: "1.0";
  fictional: true;
  active: true;
  exerciseId: string;
  sourceDeviceId: string;
  sessionExternalId: string;
  incidentExternalId: string;
  unitExternalId: string;
  patientExternalId: string | null;
  assignmentVersion: number;
  validFrom: number;
  expiresAt: number;
}

export type Reading =
  | { observationType: "NIBP"; unit: "mmHg"; value: { systolic: number; diastolic: number } }
  | { observationType: "SPO2"; unit: "%"; value: number }
  | { observationType: "HEART_RATE"; unit: "bpm"; value: number }
  | { observationType: "RESPIRATORY_RATE"; unit: "breaths/min"; value: number }
  | { observationType: "ETCO2"; unit: "kPa"; value: number }
  | { observationType: "TEMPERATURE"; unit: "°C"; value: number }
  | { observationType: "BLOOD_GLUCOSE"; unit: "mmol/L"; value: number }
  | { observationType: "ECG_12_LEAD_ACQUIRED" | "SHOCK"; unit: "event"; value: true };

export type Observation = Reading & {
  schemaVersion: "1.0";
  eventId: string;
  sessionExternalId: string;
  incidentExternalId: string;
  unitExternalId: string;
  patientExternalId?: string;
  deviceExternalId: string;
  measuredAt: string;
  emittedAt: string;
  sequenceNumber: number;
  quality: "SIMULATED";
  metadata: {
    fictional: true;
    sourceSystem: "SYNAPSE_FACILITATOR";
    sourceType: "SIMULATED_DEVICE";
    captureId: string;
    exerciseId: string;
    assignmentVersion: number;
    sourceEventType: CanonicalDeviceEvent["eventType"];
    traceId?: string;
  };
};

export function identifier(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function validLink(link: unknown, exerciseId: string, now: number): link is RelayLink {
  if (!link || typeof link !== "object") return false;
  const grant = link as RelayLink;
  return grant.schemaVersion === "1.0" && grant.active === true && grant.fictional === true
    && grant.exerciseId === exerciseId && [
      grant.exerciseId, grant.organisationId, grant.trainingSessionId, grant.fictionalPatientId,
      grant.sourceDeviceId, grant.sessionExternalId, grant.incidentExternalId, grant.unitExternalId,
    ].every(identifier)
    && (grant.patientExternalId === null || identifier(grant.patientExternalId))
    && Number.isSafeInteger(grant.assignmentVersion) && grant.assignmentVersion >= 1
    && Number.isSafeInteger(grant.validFrom) && Number.isSafeInteger(grant.expiresAt)
    && grant.validFrom <= now && now < grant.expiresAt;
}

export function matchesAssignment(link: RelayLink, event: Observation): boolean {
  return link.exerciseId === event.metadata.exerciseId
    && link.assignmentVersion === event.metadata.assignmentVersion
    && link.sourceDeviceId === event.deviceExternalId
    && link.sessionExternalId === event.sessionExternalId
    && link.incidentExternalId === event.incidentExternalId
    && link.unitExternalId === event.unitExternalId
    && (link.patientExternalId ?? undefined) === event.patientExternalId;
}

function checked(value: number, max: number, min = 0): number {
  // Technical acceptance limits from the pinned wire schema, not clinical advice.
  if (!Number.isFinite(value) || value < min || value > max) throw new Error("INVALID_VALUE");
  return value;
}

function readings(capture: CanonicalDeviceEvent): Reading[] {
  const values = capture.values;
  const output: Reading[] = [];
  switch (capture.eventType) {
    case "DEFIB_SAT":
      if (values.spo2Percent !== null)
        output.push({ observationType: "SPO2", unit: "%", value: checked(values.spo2Percent, 100) });
      if (values.heartRateBpm !== null)
        output.push({ observationType: "HEART_RATE", unit: "bpm", value: checked(values.heartRateBpm, 400) });
      break;
    case "DEFIB_NIBP":
      if (values.systolicMmHg !== null && values.diastolicMmHg !== null)
        output.push({ observationType: "NIBP", unit: "mmHg", value: {
          systolic: checked(values.systolicMmHg, 400), diastolic: checked(values.diastolicMmHg, 300),
        } });
      break;
    case "DEFIB_ETCO2":
      if (values.etco2Kpa !== null)
        output.push({ observationType: "ETCO2", unit: "kPa", value: checked(values.etco2Kpa, 20) });
      if (values.respiratoryRatePerMin !== null)
        output.push({ observationType: "RESPIRATORY_RATE", unit: "breaths/min", value: checked(values.respiratoryRatePerMin, 150) });
      break;
    case "DEFIB_TEMP":
      if (values.temperatureCelsius !== null)
        output.push({ observationType: "TEMPERATURE", unit: "°C", value: checked(values.temperatureCelsius, 50, 20) });
      break;
    case "DEFIB_BS":
      if (values.bloodGlucoseMmolL !== null)
        output.push({ observationType: "BLOOD_GLUCOSE", unit: "mmol/L", value: checked(values.bloodGlucoseMmolL, 100) });
      break;
    case "DEFIB_EKG12":
      if (!identifier(capture.rawPayload.traceId)) throw new Error("INVALID_TRACE");
      output.push({ observationType: "ECG_12_LEAD_ACQUIRED", unit: "event", value: true });
      break;
    case "DEFIB_SHOCK":
      output.push({ observationType: "SHOCK", unit: "event", value: true });
  }
  return output;
}

/** Computed once in the transaction accepting the simulated acquisition. */
export function projectCapture(link: RelayLink, capture: CanonicalDeviceEvent, revision: number): Observation[] {
  if (capture.fictional !== true || capture.schemaVersion !== 1
      || !identifier(capture.eventId) || capture.eventId !== capture.idempotencyKey
      || !Number.isSafeInteger(revision) || revision < 1
      || !Number.isSafeInteger(capture.measuredAtEpochMs) || !Number.isSafeInteger(capture.generatedAtEpochMs)
      || !validLink(link, capture.sessionId, capture.measuredAtEpochMs)
      || capture.sourceDeviceId !== link.sourceDeviceId) throw new Error("INVALID_SCOPE");
  return readings(capture).map((reading) => ({
    ...reading,
    schemaVersion: "1.0",
    eventId: `${capture.eventId}-${reading.observationType}`,
    sessionExternalId: link.sessionExternalId,
    incidentExternalId: link.incidentExternalId,
    unitExternalId: link.unitExternalId,
    ...(link.patientExternalId ? { patientExternalId: link.patientExternalId } : {}),
    deviceExternalId: capture.sourceDeviceId,
    measuredAt: new Date(capture.measuredAtEpochMs).toISOString(),
    emittedAt: new Date(capture.generatedAtEpochMs).toISOString(),
    sequenceNumber: revision,
    quality: "SIMULATED",
    metadata: {
      fictional: true,
      sourceSystem: "SYNAPSE_FACILITATOR",
      sourceType: "SIMULATED_DEVICE",
      captureId: capture.eventId,
      exerciseId: capture.sessionId,
      assignmentVersion: link.assignmentVersion,
      sourceEventType: capture.eventType,
      ...(reading.observationType === "ECG_12_LEAD_ACQUIRED" ? { traceId: capture.rawPayload.traceId as string } : {}),
    },
  }));
}
