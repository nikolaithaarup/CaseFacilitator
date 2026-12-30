import { useState } from "react";
import type { PatientVitals } from "../domain/cases/types";
import { actions } from "./actions";
import { Editor, stateLabel } from "./Editor.web";
import { duration, matches, vitalText, type Exercise, type Props } from "./display";
import { Icon, Modal, Search } from "./Kit.web";
import type { StaffProps } from "./Log.web";

const groups = ["ABCDE", "HLR", "Målinger", "Medicin", "ITLS", "Traume", "Anamnese", "Øvrige"];
const letters = ["A","B","C","D","E"];

export function Registration({session, view, send, connected, pending}: Props & { session: Exercise }) {
  // Learner choices are independent of expected actions and triggers.
  const category = session.scenario?.category;
  const [group, setGroup] = useState(category === "HLR" ? "HLR" : category === "TRAUMA" ? "ITLS" : "ABCDE");
  const [letter, setLetter] = useState("A");
  const [query, change] = useState("");
  const staff = view.role === "INSTRUCTOR_LEAD" || view.role === "INSTRUCTOR_ASSISTANT";
  const recent = [...session.events].reverse().find(e => e.uid === view.uid && e.actionId && !e.assessment &&
    !session.events.some(v => v.corrects === e.eventId));
  const filtered = actions.filter(a => !(a.alsOnly && session.blsOnly) && (query.trim()
    ? matches([a.group, a.label].join(" "), query)
    : a.group === (group === "ABCDE" ? letter : group)));
  return <>
    <Search hint="Find handling eller behandling" value={query} change={change} name="action-search"/>
    {!query.trim() && <>
      <div className="cf-row cf-wrap cf-category">
        {groups.map(key => <button key={key} aria-pressed={group===key} onClick={() => setGroup(key)}>{key}</button>)}
      </div>
      {group === "ABCDE" && <div className="cf-choice cf-letters">{letters.map(key =>
        <button key={key} aria-pressed={letter===key} onClick={() => setLetter(key)}>{key}</button>)}</div>}
    </>}
    <div className="cf-grid-actions">
      {filtered.map(a => <button data-testid={"action-"+a.id} key={a.id}
        disabled={!connected || pending || session.status !== "ACTIVE"}
        onClick={() => void send({type:"action",actionId:a.id})}>
        <Icon name="plus" size={16}/><span>{query && <small>{a.group}</small>}{a.label}</span>
      </button>)}
    </div>
    {!filtered.length && <p className="cf-muted">Ingen handlinger fundet.</p>}
    <div className="cf-recent" role="status">{recent
      ? <><Icon name="check"/><span>{duration(recent.elapsedMs)} · {recent.label}</span></>
      : staff ? "Tryk for at registrere en handling som instruktør." : "Tryk for at registrere din handling."}</div>
  </>;
}

export function Progress({session, send, connected, pending}: StaffProps) {
  const {scenario, patient} = session;
  const [draft, setDraft] = useState<Partial<PatientVitals>>({});
  const [rhythm, setRhythm] = useState<string|null|undefined>();
  const [selected, select] = useState<string>();
  const target = scenario.states.find(s => s.id === selected && s.id !== patient.id);
  const disabled = pending || !connected || session.status !== "ACTIVE";
  return <>
    <h3>Tilpas aktuelle værdier</h3>
    <form onSubmit={e => {
      e.preventDefault();
      if (!disabled) void send({type:"adjust",vitals:draft,rhythm});
    }}>
      <Editor values={patient.vitals} draft={draft} onChange={setDraft}
        rhythm={rhythm === undefined ? session.rhythm : rhythm} onRhythm={setRhythm}/>
      <button type="submit" className="cf-primary cf-wide" data-testid="adjust"
        disabled={disabled || (!Object.keys(draft).length && rhythm === undefined)}>Opdatér</button>
    </form>
    {scenario.states.length > 1 && <>
      <h3>Skift tilstand</h3>
      {scenario.states.map(s => <button key={s.id} data-testid={"state-"+s.id} className="cf-state"
        disabled={disabled || s.id === patient.id} onClick={() => select(s.id)}>
        <span><b>{stateLabel(scenario,s)}{s.id === patient.id ? " · Aktuel" : ""}</b>
          <small>{s.extraInfo || vitalText(s.vitals)}</small></span><Icon name="right"/>
      </button>)}
    </>}
    {target && <Modal title={"Skift til "+stateLabel(scenario,target)+"?"} close={() => select(undefined)}>
      <p>{target.extraInfo}</p><p>{vitalText(target.vitals)}</p>
      <p>Trinnets værdier erstatter de aktuelle. Kontrollér også det valgte EKG-mønster.</p>
      <button className="cf-primary" disabled={disabled} data-testid="confirm" onClick={() => {
        select(undefined);
        void send({type:"progress",stateId:target.id});
      }}>Skift tilstand</button>
    </Modal>}
  </>;
}
