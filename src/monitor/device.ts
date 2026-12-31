import type { PatientVitals } from "../domain/cases/types";
import type { FacilitatorDefibEventType } from "../integrations/deviceEvents";
import { traceFor, type Trace } from "./rhythms";

// These are simulator UI delays and the legacy manual energy menu, never treatment advice.
export const jouleOptions = [10, 15, 20, 30, 50, 70, 85, 100, 120, 150, 200];
export const measurements = {
  SAT: { label: "SpO₂", delay: 2200 },
  NIBP: { label: "NIBP", delay: 4200 },
  ETCO2: { label: "EtCO₂", delay: 3200 },
  BS: { label: "BS", delay: 2800 },
  TEMP: { label: "Temp.", delay: 2800 },
  EKG12: { label: "12-afl. EKG", delay: 12000 },
} as const;
export type Kind = keyof typeof measurements;
export type Sensor = "ecg" | "pleth" | "capno";
type Quality = "connected" | "off" | "artifact";
type Sensors = Record<Sensor, Quality>;
const sensorFor: Partial<Record<Kind, Sensor>> = { SAT: "pleth", ETCO2: "capno", EKG12: "ecg" };

export type DeviceCommand =
  | { op: "power"; on: boolean }
  | { op: "measure"; kind: Kind; owner?: string }
  | { op: "charge"; joules: number; owner?: string }
  | { op: "finish" | "cancel" | "shock"; operationId: string }
  | { op: "sensor"; sensor: Sensor; quality: Quality };

interface Scope { sessionId: string; patientId: string; deviceId: string }
interface DeviceContext extends Scope {
  eventId: string;
  now: number;
  vitals: Partial<PatientVitals>;
  rhythm: string | null;
}
type Operation = {
  id: string;
  owner: string;
  startedAt: number;
  dueAt: number;
  expiresAt: number;
} & ({ kind: "CHARGE"; joules: number } | { kind: Kind });
type Phase = "off" | "idle" | "charging" | "charged" | "measuring" | "discharged" | "cancelled" | "shock" | "error";
type Values = Partial<Record<keyof PatientVitals, number | null>>;
export interface Capture {
  id: string;
  at: number;
  values: Values;
  trace?: Trace;
}
export interface Device extends Scope {
  phase: Phase;
  sensors: Sensors;
  operation: Operation | null;
  captures: Partial<Record<Kind, Capture>>;
  message: string;
}
export interface MonitorView extends Omit<Device, keyof Scope> {
  live: {
    hr: number | null;
    spo2: number | null;
    pulse: number | null;
    etco2: number | null;
    rr: number | null;
    trace: Trace | null;
  };
}
interface Result {
  device: Device;
  label: string;
  type?: FacilitatorDefibEventType;
  payload?: Record<string, unknown>;
}

const disconnected: Sensors = { ecg: "off", pleth: "off", capno: "off" };
const sensorLabels = { ecg: "EKG", pleth: "Pleth", capno: "Kapnografi" };
const qualityLabels = { connected: "tilsluttet", off: "frakoblet", artifact: "artefakt" };
function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function initial({ sessionId, patientId, deviceId }: Scope): Device {
  return { sessionId, patientId, deviceId, phase: "off", sensors: disconnected,
    operation: null, captures: {}, message: "Monitor slukket" };
}

export function invalidateDevice(device: Device): Device {
  if (!device.operation) return device;
  return { ...device, phase: "cancelled", operation: null, message: "Afbrudt af instruktør" };
}

/** Only acquired values and currently connected channels, never the patient or case object. */
export function monitorView(device: Device | null | undefined, vitals: Partial<PatientVitals>, rhythm: string | null): MonitorView {
  const { phase, operation, captures, message, sensors } =
    device ?? initial({ sessionId: "", patientId: "", deviceId: "" });
  const ecg = sensors.ecg === "connected", pleth = sensors.pleth === "connected", capno = sensors.capno === "connected";
  const hr = ecg && rhythm !== "VF" ? finite(vitals.hr) : null;
  return {
    phase, operation, message, sensors,
    captures: phase === "off" ? {} : captures,
    live: {
      hr,
      trace: ecg ? traceFor(rhythm, hr) : null,
      spo2: pleth ? finite(vitals.spo2) : null,
      pulse: pleth ? finite(vitals.hr) : null,
      etco2: capno ? finite(vitals.etco2) : null,
      rr: capno ? finite(vitals.rr) : null,
    },
  };
}

function outcome(device: Device, phase: Phase, message: string): Result {
  return { device: { ...device, operation: null, phase, message }, label: message };
}

function acquire(device: Device, kind: Kind, ctx: DeviceContext): Result {
  const { vitals: v, eventId: id, now: at, rhythm } = ctx;
  const sensor = sensorFor[kind];
  const name = measurements[kind].label;
  if (sensor && device.sensors[sensor] !== "connected")
    return outcome(device, "error", name + " · " + qualityLabels[device.sensors[sensor]]);
  let values: Values = {};
  let trace: Trace | null = null;
  switch (kind) {
    case "NIBP": values = { btSys: finite(v.btSys), btDia: finite(v.btDia) }; break;
    case "SAT": values = { spo2: finite(v.spo2), hr: finite(v.hr) }; break;
    case "ETCO2": values = { etco2: finite(v.etco2), rr: finite(v.rr) }; break;
    case "BS": values = { bs: finite(v.bs) }; break;
    case "TEMP": values = { temp: finite(v.temp) }; break;
    case "EKG12": trace = traceFor(rhythm, finite(v.hr)); break;
  }
  // Secondary numbers cannot turn a failed primary acquisition into a successful
  // scenario trigger. A cuff reading, in particular, needs both halves.
  const available = kind === "SAT" ? values.spo2 != null
    : kind === "ETCO2" ? values.etco2 != null
    : kind === "NIBP" ? values.btSys != null && values.btDia != null
    : kind === "EKG12" ? trace != null
    : kind === "BS" ? values.bs != null
    : values.temp != null;
  if (!available)
    return outcome(device, "error", name + " · Ingen måleværdi i scenariet");
  const shot: Capture = { id, at, values, ...(trace && { trace }) };
  const saved = { ...device, captures: { ...device.captures, [kind]: shot } };
  return {
    ...outcome(saved, "idle", name + " · Gemt"),
    type: `DEFIB_${kind}`,
    payload: trace ? { traceId: id, trace } : values,
  };
}

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error("Ugyldig eller forældet monitorhandling");
}

/**
 * Called inside the authenticated gateway transaction, after lifecycle, role,
 * event id, revision and scope checks. No timers and no client-supplied readings.
 */
export function applyDevice(previous: Device | null | undefined, command: DeviceCommand, ctx: DeviceContext): Result {
  const d = previous ?? initial(ctx);
  check(ctx.sessionId && ctx.patientId && ctx.deviceId && ctx.eventId && Number.isSafeInteger(ctx.now));
  check(d.sessionId === ctx.sessionId && d.patientId === ctx.patientId && d.deviceId === ctx.deviceId);
  check(command && typeof command === "object" && !Array.isArray(command));
  if (command.op === "power") {
    check(typeof command.on === "boolean" && command.on === (d.phase === "off"));
    return command.on
      ? outcome({ ...d, sensors: { ...disconnected, ecg: "connected" } }, "idle", "Monitor tændt")
      : outcome({ ...d, sensors: disconnected }, "off", d.operation ? "Afbrudt · Monitor slukket" : "Monitor slukket");
  }
  check(d.phase !== "off");
  const op = d.operation;
  if (command.op === "sensor") {
    const { sensor, quality } = command;
    check(!op && typeof sensor === "string" && Object.hasOwn(sensorLabels, sensor));
    check(typeof quality === "string" && Object.hasOwn(qualityLabels, quality));
    return outcome({ ...d, sensors: { ...d.sensors, [sensor]: quality } }, "idle",
      sensorLabels[sensor] + " · " + qualityLabels[quality]);
  }
  if (command.op === "measure" || command.op === "charge") {
    check(!op);
    const owner = command.owner ?? "";
    check(typeof owner === "string" && /^[a-zA-Z0-9_-]{0,64}$/.test(owner));
    const base = { owner, id: ctx.eventId, startedAt: ctx.now };
    if (command.op === "charge") {
      check(jouleOptions.includes(command.joules));
      const message = `Oplader · ${command.joules} J`;
      const operation: Operation = { ...base, kind: "CHARGE", joules: command.joules,
        dueAt: ctx.now + 3000, expiresAt: ctx.now + 33000 };
      return { device: { ...d, phase: "charging", operation, message }, label: message };
    }
    const { kind } = command;
    check(typeof kind === "string" && Object.hasOwn(measurements, kind));
    const { delay, label } = measurements[kind];
    const sensor = sensorFor[kind];
    if (sensor && d.sensors[sensor] === "artifact")
      return outcome(d, "error", label + " · Artefakt, kontrollér sensor");
    if (kind === "EKG12" && d.sensors.ecg !== "connected")
      return outcome(d, "error", "EKG · Elektroder frakoblet");
    if (kind === "EKG12" && !traceFor(ctx.rhythm, finite(ctx.vitals.hr)))
      return outcome(d, "error", "EKG · Ingen kurve i scenariet");
    const sensors = sensor ? { ...d.sensors, [sensor]: "connected" } : d.sensors;
    const message = label + " · Måler";
    const operation: Operation = { ...base, kind, dueAt: ctx.now + delay, expiresAt: ctx.now + delay + 10000 };
    return { device: { ...d, phase: "measuring", sensors, operation, message }, label: message };
  }

  check(op && op.id === command.operationId && ctx.now >= op.startedAt);
  if (command.op === "cancel") {
    return op.kind === "CHARGE"
      ? outcome(d, "discharged", `Afladet · ${op.joules} J`)
      : outcome(d, "cancelled", measurements[op.kind].label + " · Annulleret");
  }
  check(ctx.now >= op.dueAt && ctx.now < op.expiresAt);
  if (command.op === "shock") {
    check(d.phase === "charged" && op.kind === "CHARGE");
    return { ...outcome(d, "shock", `Simuleret stød · ${op.joules} J`),
      type: "DEFIB_SHOCK", payload: { joules: op.joules, chargeId: op.id } };
  }
  check(command.op === "finish");
  if (op.kind === "CHARGE") {
    check(d.phase === "charging" && ctx.now < op.dueAt + 10000);
    const message = `Opladet · ${op.joules} J`;
    return { device: { ...d, phase: "charged", message }, label: message,
      type: "DEFIB_CHARGE", payload: { joules: op.joules, chargeId: op.id } };
  }
  check(d.phase === "measuring");
  return acquire(d, op.kind, ctx);
}
