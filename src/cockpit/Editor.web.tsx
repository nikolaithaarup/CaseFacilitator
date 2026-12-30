import { useState } from "react";
import type { CaseScenario, PatientState, PatientVitals } from "../domain/cases/types";
import { rhythmKeys } from "../monitor/rhythms";
import { ranges, type Setup } from "../workflow/types";
import { actionById } from "./actions";
import { da, vitalKeys, vitalInfo, vitalText } from "./display";
import { Icon } from "./Kit.web";

const rhythmNames = { SINUS: "Sinusrytme", AF: "Atrieflimren", SVT: "SVT", VF: "VF", VT: "VT" };

export function stateLabel(scenario: CaseScenario, state: PatientState) {
  const pos = scenario.states.findIndex(s => s.id === state.id);
  return state.id === scenario.initialStateId ? "Start" : "Trin " + (pos + 1);
}

interface EditorProps {
  values: Partial<PatientVitals>;
  rhythm?: string | null;
  onChange: (vitals: Partial<PatientVitals>) => void;
  onRhythm: (value: string | null) => void;
  draft: Partial<PatientVitals>;
}

export function Editor({ values, rhythm, onChange, onRhythm, draft }: EditorProps) {
  return <>
    <div className="cf-fields">
      {vitalKeys.map(k => <label key={k}>
        <span>{vitalInfo[k][0]} <small>{vitalInfo[k][1]}</small></span>
        <input aria-label={vitalInfo[k][0]} type="number" placeholder={da(values[k])}
          step={["etco2", "temp", "bs"].includes(k) ? "any" : 1}
          min={ranges[k][0]} max={ranges[k][1]} value={draft[k] ?? ""}
          onChange={e => {
            const updated = { ...draft };
            if (!Number.isFinite(e.target.valueAsNumber)) delete updated[k];
            else updated[k] = e.target.valueAsNumber;
            onChange(updated);
          }}/>
      </label>)}
    </div>
    <p className="cf-hint">Tomme felter beholder de viste værdier. En streg betyder, at værdien mangler.</p>
    <label className="cf-row cf-between">EKG-mønster
      <select value={rhythm ?? ""} data-testid="rhythm" onChange={e => onRhythm(e.target.value || null)}>
        <option value="">Intet mønster</option>
        {rhythmKeys.map(key => <option value={key} key={key}>{rhythmNames[key]}</option>)}
      </select>
    </label>
    <p className="cf-hint">Vælg mønster og puls til den skematiske øvelseskurve. Ingen automatisk fortolkning.</p>
  </>;
}

export function Template({scenario, setup, change}: {
  scenario: CaseScenario; setup: Setup; change: (setup: Setup) => void;
}) {
  const initial = scenario.states.find(s => s.id === scenario.initialStateId)!;
  const [reset, setReset] = useState(0);
  const available = scenario.transitions.filter(t => scenario.category !== "HLR" &&
    t.fromStateId !== t.toStateId && !/rosc/i.test(t.toStateId) && actionById.has(t.actionId) &&
    scenario.states.some(s => s.id === t.toStateId) && scenario.states.some(s => s.id === t.fromStateId));
  return <details>
    <summary><Icon name="tune"/> Tilpas patient og forløb</summary>
    <div className="cf-row cf-between">
      <b>Fiktiv patient</b>
      <button type="button" className="cf-link" onClick={() => {
        setReset(v => v + 1);
        change({caseId: scenario.id, hlrMode: setup.hlrMode});
      }}>Nulstil ændringer</button>
    </div>
    <div key={reset} className="cf-fields cf-person">
      <label>Alder
        <input type="number" min={0} max={120} step={1} required
          defaultValue={setup.age ?? scenario.patientInfo.age}
          onChange={e => change({...setup, age: e.target.valueAsNumber})}/>
      </label>
      <label>Køn
        <select value={setup.sex ?? scenario.patientInfo.sex}
          onChange={e => change({...setup, sex: e.target.value === "M" ? "M" : "K"})}>
          <option value="M">Mand</option><option value="K">Kvinde</option>
        </select>
      </label>
    </div>
    <p className="cf-hint">De oprindelige casetekster ændres ikke. Tilpas meldingen mundtligt ved ændringer.</p>
    <Editor values={initial.vitals} rhythm={setup.rhythm} draft={setup.vitals ?? {}}
      onRhythm={rhythm => change({...setup, rhythm})} onChange={vitals => change({...setup, vitals})}/>
    <h3>Scenariets udvikling</h3>
    <p className="cf-hint">{available.length
      ? "Du styrer udviklingen manuelt. Vælg kun overgange, du selv har gennemgået. De valgte skift sker automatisk ved registrering."
      : "Du styrer selv alle ændringer under øvelsen."}</p>
    {scenario.states.map(s => <details className="cf-sub" key={s.id}>
      <summary>{stateLabel(scenario, s)} · {s.extraInfo || s.abcde.C || "Vis værdier"}</summary>
      <p>{vitalText(s === initial ? {...s.vitals, ...setup.vitals} : s.vitals)}</p>
      {available.filter(t => t.fromStateId === s.id).map(t => {
        const ids = setup.transitionIds ?? [];
        const target = scenario.states.find(v => v.id === t.toStateId)!;
        return <label className="cf-trigger" key={t.id}>
          <input type="checkbox" checked={ids.includes(t.id)}
            onChange={e => change({...setup, transitionIds: e.target.checked ? [...ids, t.id] : ids.filter(id => id !== t.id)})}/>
          <span>{actionById.get(t.actionId)?.label} → {stateLabel(scenario, target)}
            <small>{target.extraInfo || vitalText(target.vitals)}</small></span>
        </label>;
      })}
    </details>)}
  </details>;
}
