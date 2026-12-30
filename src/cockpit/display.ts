import type { CaseScenario, ExpectedAction, HlrLevel, PatientVitals } from "../domain/cases/types";
import type { Command, Entry, Role, Status, Workspace } from "../workflow/types";
import { actionById } from "./actions";

export interface Props {
  view: Workspace;
  send: (command: Command) => Promise<void>;
  pending: boolean;
  connected: boolean;
  elapsedMs: number;
  onExit: () => void;
}

export type Exercise = NonNullable<Workspace["session"]>;
export type StaffExercise = Exercise & { scenario: CaseScenario; patient: NonNullable<Exercise["patient"]> };

export const roleNames: Record<Role, string> = {
  INSTRUCTOR_ASSISTANT: "Assistent",
  INSTRUCTOR_LEAD: "Instruktør",
  MONITOR_DEVICE: "Monitor",
  LEARNER_UNIT: "Elev",
};

export const phases: Record<Status, string> = {
  PREPARING: "Under forberedelse",
  OPEN: "Klar",
  ACTIVE: "I gang",
  PAUSED: "På pause",
  FINISHED: "Afsluttet",
  ARCHIVED: "Arkiveret",
};

export const categories = { MEDICAL: "Medicinsk", TRAUMA: "Traume", HLR: "HLR" };
export function level(scenario: CaseScenario) {
  return scenario.meta?.difficultyKnown === false ? "Ikke angivet" : "Niveau " + scenario.difficulty;
}

export const vitalInfo = {
  hr: ["Puls", "/min"],
  spo2: ["SpO₂", "%"],
  rr: ["RF", "/min"],
  btSys: ["BT sys.", "mmHg"],
  btDia: ["BT dia.", "mmHg"],
  etco2: ["EtCO₂", "kPa"],
  bs: ["BS", "mmol/L"],
  temp: ["Temp.", "°C"],
  gcs: ["GCS", ""],
  painNrs: ["NRS", ""],
} as const;
export type Vital = keyof PatientVitals;
export const vitalKeys = Object.keys(vitalInfo) as Vital[];

export function duration(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  return (hours ? pad(hours) + ":" : "") + pad(Math.floor(total / 60) % 60) + ":" + pad(total % 60);
}

export function da(n?: number | null) {
  return typeof n === "number" && Number.isFinite(n) ? String(n).replace(".", ",") : "—";
}

export function vitalText(values: Partial<PatientVitals>) {
  return vitalKeys.filter(k => Object.hasOwn(values, k))
    .map(k => [vitalInfo[k][0], da(values[k]), vitalInfo[k][1]].filter(Boolean).join(" ")).join(" · ");
}

export function objectiveText(o: ExpectedAction) {
  return o.title || o.label || o.actionLabel || actionById.get(o.actionId)?.label || o.actionId;
}

export function objectives(scenario: CaseScenario, mode: HlrLevel) {
  return scenario.expectedActions.filter(o => !(scenario.category === "HLR" && mode === "BLS" && actionById.get(o.actionId)?.alsOnly));
}

// Only evidence on the timeline counts. A facilitator assessment, correction
// or a subsequent projection of the patient state is never a learner action.
export function evidence(events: Entry[], actionId: string) {
  const corrected = new Set(events.map(e => e.corrects).filter(Boolean));
  const related = events.filter(e => e.actionId === actionId && !corrected.has(e.eventId) && !e.corrects);
  const last = related.filter(e => e.assessment).at(-1);
  return {
    observation: related.find(e => !e.assessment),
    assessment: last?.assessment,
    assessor: last?.role,
  };
}

export function matches(text: string, search: string) {
  const normalized = text.toLocaleLowerCase("da");
  return search.trim().toLocaleLowerCase("da").split(/\s+/).every(word => normalized.includes(word));
}

export function isClosed(session: Exercise) {
  return session.status === "ARCHIVED" || session.status === "FINISHED";
}
