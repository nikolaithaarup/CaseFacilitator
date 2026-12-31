import { useEffect, useRef, type ReactNode } from "react";
import type { CaseScenario, PatientVitals } from "../domain/cases/types";
import { da } from "./display";

const paths = {
  heart: "M20 13L12 21 4 13C-3 5 7 -1 12 6C17 -1 27 5 20 13 M2 12H8L10 9 13 15 15 12H21",
  trauma: "M8 3H16V8H21V16H16V21H8V16H3V8H8Z",
  pulse: "M2 12H7L10 3 14 21 17 12H22",
  search: "M16.5 16.5 22 22M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0Z",
  star: "M12 2L15.2 8.5 22.4 9.5 17.2 14.6 18.5 21.8 12 18.4 5.5 21.8 6.8 14.6 1.6 9.5 8.8 8.5Z",
  history: "M4 10A9 9 0 1 1 4 16M3 5V11H9M12 7V12L15 14",
  book: "M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20",
  right: "M9 5L16 12 9 19",
  left: "M15 5L8 12 15 19",
  next: "M4 12H20M14 6L20 12 14 18",
  team: "M3 20V18C3 12 15 12 15 18V20M12 7A3 3 0 1 1 6 7 3 3 0 1 1 12 7ZM16 4Q21 7 16 10M17 14Q22 15 21 20",
  monitor: "M5 4H19Q21 4 21 6V15Q21 17 19 17H5Q3 17 3 15V6Q3 4 5 4ZM12 17V21M8 21H16M6 11H9L11 7 13 14 15 11H18",
  edit: "M4 7H2V21H17V18M6 13L17 2 22 7 11 18 5 19ZM14 5L19 10",
  play: "M6 4L20 12 6 20Z",
  stop: "M5 5H19V19H5Z",
  pause: "M6 4H9V20H6ZM15 4H18V20H15Z",
  close: "M5 5L19 19M5 19L19 5",
  check: "M4 12L9 17 20 6",
  plus: "M12 5V19M5 12H19",
  archive: "M3 4H21V9H3ZM5 9V20H19V9M10 13H14",
  exit: "M11 4H4V20H11M10 12H22M17 7L22 12 17 17",
  copy: "M8 8H21V21H8Z M4 16H3V3H16V4",
  correct: "M8 6L3 11 8 16M4 11H16Q21 11 21 16V19",
  list: "M4 6H5M4 12H5M4 18H5M10 6H20M10 12H20M10 18H20",
  tune: "M3 7H8M13 7H21M3 17H13M18 17H21 M13 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z",
  pin: "M12 3V21M3 12H21M5 12A7 7 0 1 1 19 12A7 7 0 1 1 5 12Z",
};

export function Icon({name, size = 18, fill = false}: {name: keyof typeof paths; size?: number; fill?: boolean}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}

export function CategoryIcon({scenario}: {scenario: CaseScenario}) {
  return <span className="cf-symbol"><Icon size={22} name={scenario.category === "TRAUMA" ? "trauma" : scenario.category === "HLR" ? "heart" : "pulse"} /></span>;
}

export function Search({name, hint, value, change}: {name: string; hint: string; value: string; change: (q:string)=>void}) {
  return <label className="cf-search"><Icon name="search"/><input type="search" autoComplete="off" data-testid={name}
    placeholder={hint} aria-label={hint} value={value} onChange={e => change(e.target.value)}/></label>;
}

export function Modal({title, close, children}: {title: string; close: ()=>void; children: ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog className="cf-dialog" ref={ref} aria-label={title} onCancel={close}>
    <div className="cf-row cf-between"><h2>{title}</h2><button className="cf-icon" aria-label="Luk" onClick={close}><Icon name="close"/></button></div>
    {children}
  </dialog>;
}

export function VitalStrip({values}: {values:Partial<PatientVitals>}) {
  const readings = [
    ["Puls", da(values.hr), "/min"],
    ["SpO₂", da(values.spo2), "%"],
    ["RF", da(values.rr), "/min"],
    ["BT", da(values.btSys) + "/" + da(values.btDia), "mmHg"],
    ["EtCO₂", da(values.etco2), "kPa"],
    ["GCS", da(values.gcs), ""],
  ];
  return <dl className="cf-vitals">{readings.map(([label, value, unit]) =>
    <div key={label}><dt>{label}</dt><dd>{value}<small>{unit}</small></dd></div>)}</dl>;
}

export function CaseNotes({scenario}: {scenario: CaseScenario}) {
  const {patientInfo, diagnosis, actionDiagnoses, schoolPeriods, meta} = scenario;
  return <details>
    <summary>Baggrund og kilde</summary>
    {patientInfo.history && <p>{patientInfo.history}</p>}
    {!!patientInfo.meds?.length && <p>Fast medicin · {patientInfo.meds.join(", ")}</p>}
    {diagnosis && <p>{diagnosis}</p>}
    {!!actionDiagnoses.length && <p>Aktionsdiagnoser · {actionDiagnoses.join(" · ")}</p>}
    {!!schoolPeriods.length && <p>Skoleperioder · {schoolPeriods.join(", ")}</p>}
    <p className="cf-muted">{String(meta?.source || "Lokal case")} · {scenario.id}</p>
    {scenario.category === "TRAUMA" && <p className="cf-muted">EtCO₂ fra traumecasen er udeladt, da enheden ikke er angivet.</p>}
    <p className="cf-muted">Fiktiv undervisningscase. Casens forløb og mål skal vurderes af instruktøren før brug.</p>
  </details>;
}
