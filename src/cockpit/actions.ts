import { MEDICATIONS } from "../data/medications";

// Shared registration vocabulary. It carries no case, timing, dose, scoring
// or transition information. Only the server can accept a registration.
export interface Registration {
  id: string;
  label: string;
  group: string;
  alsOnly?: boolean;
}

function group(group: string, entries: Record<string, string>, alsOnly = false): Registration[] {
  return Object.entries(entries).map(([id, label]) => ({ id, label, group, alsOnly }));
}

export const actions: Registration[] = [
  ...group("A", {
    A_AVPU_GCS_ASSESS: "AVPU",
    A_SE_LYT_FOEL_AIRWAY: "Se, lyt og føl",
    A_LOOK_FOR_STRIDOR_SWELLING: "Inspicér mund",
    A_JAW_CHIN_LIFT: "Kæbeløft",
    A_SUCTION_OR_FINGERSWEEP: "Sug eller rens luftveje",
    A_OPA: "OPA",
    A_NPA: "NPA",
    A_HEIMLICH_BACKBLOWS: "Heimlich eller rygslag",
  }),
  ...group("B", {
    B_RESP_RATE_QUALITY: "Vurdér respiration",
    B_AUSCULTATE_LUNGS: "Auskultér lunger",
    B_POSITIONING: "Lejring",
    B_PSYCHOLOGICAL_FIRST_AID: "Psykisk førstehjælp",
    B_OXYGEN_TITRATE: "Næsebrille eller maske",
    B_BVM_SUPPORT: "Støtteventilation",
    B_NEBULIZED_SALBUTAMOL: "Nebulisator",
  }),
  ...group("C", {
    C_LOOK_FEEL_BLEEDING: "Undersøg for blødning",
    C_SKIN_TEMP_COLOR_SWEAT: "Hud, farve og temperatur",
    C_CRT_MEASURE: "Kapillærrespons",
    C_PULSE_ASSESS: "Vurdér puls",
    C_POSITION_LEGS_UP: "Benløft",
    C_STOP_BLEEDING: "Stands blødning",
    ACTION_VALSALVA: "Valsalva-manøvre",
  }),
  ...group("C", { C_IV_ACCESS: "IV-adgang" }, true),
  ...group("D", {
    D_GCS: "Vurdér GCS",
    D_NEURO_EXAM_STROKE: "Neurologisk undersøgelse",
    D_PUPILS: "Undersøg pupiller",
  }),
  ...group("E", {
    E_TOP_TO_TOE: "Top til tå",
    E_PREVENT_HYPOTHERMIA: "Forebyg hypotermi",
    E_COOLING_HYPERTHERMIA: "Afkøling",
    E_BURNS_COOLING: "Skyl forbrænding",
    E_SPLINT_STABILIZE: "Stabilisér brud eller luksation",
  }),
  ...group("Målinger", {
    B_SPO2_MEASURE: "Mål SpO₂",
    C_BP_MEASURE: "Mål blodtryk",
    B_ETCO2_MEASURE: "Mål EtCO₂",
    C_ECG_4_12_LEAD: "Optag EKG",
    D_BGL_CHECK: "Mål blodsukker",
    E_TEMPERATURE_ASSESS: "Mål temperatur",
  }),
  ...group("HLR", {
    CPR_ARREST_RECOGNIZED: "Hjertestop erkendt",
    CPR_CPR_STARTED: "HLR startet",
    CPR_PADS_ON: "Pads påsat",
    CPR_RHYTHM_CHECK: "Rytmetjek",
    CPR_AIRWAY: "Luftvej håndteret",
    CPR_ROSC: "ROSC meldt",
  }),
  ...group("HLR", { CPR_IV_IO: "IV/IO etableret" }, true),
  ...group("ITLS", {
    ITLS_SCENE_SIZEUP: "Scene size-up",
    ITLS_INITIAL_ASSESSMENT: "Initial assessment",
    ITLS_DECISION_RAPID_TRAUMA_SURVEY: "Rapid trauma survey",
    ITLS_DECISION_FOCUSED_EXAM: "Focused exam",
    ITLS_LOAD_AND_GO: "Load & go / stay & play",
    ITLS_SECONDARY_SURVEY: "Secondary survey",
    ITLS_ONGOING_EXAM: "Revurdering",
  }),
  ...group("Traume", {
    CSPINE_STABILIZATION: "Stabilisér halshvirvelsøjle",
    JAW_THRUST: "Kæbeløft",
    SUCTION: "Sug",
    OPA: "OPA",
    NPA: "NPA",
    LARYNX_MASK: "Larynxmaske",
    OXYGEN_APPLIED: "Ilt",
    BVM: "Ventilation",
    NEEDLE_DECOMPRESSION: "Nåledekompression",
    CHEST_SEAL: "Chest seal",
    CONTROL_MAJOR_BLEEDING: "Stop større blødning",
    TOURNIQUET: "Tourniquet",
    PELVIC_BINDER: "Bækkenbælte",
    PUPILS_CHECK: "Undersøg pupiller",
    EXPOSE_EXAMINE: "Top til tå",
    KEEP_WARM: "Forebyg hypotermi",
  }),
  ...group("Traume", { IV_ACCESS: "IV-adgang", IO_ACCESS: "IO-adgang" }, true),
  ...MEDICATIONS.map(({ id, name, type }) => ({
    id, label: name, group: "Medicin", alsOnly: type !== "oxygen",
  })),
  ...group("Øvrige", {
    ASSIST_REGISTERED: "Assistance tilkaldt",
    PATIENT_TRIAGE_CRITICAL: "Triage · kritisk",
    PATIENT_TRIAGE_NONCRITICAL: "Triage · ikke kritisk",
  }),
  ...["SAMPLER", "OPQRST", "MIDASHE"].flatMap((key) =>
    [...key].map((letter) => ({ id: key + "_" + letter, label: key + " · " + letter, group: "Anamnese" })),
  ),
];

export const actionById = new Map(actions.map((a) => [a.id, a]));
