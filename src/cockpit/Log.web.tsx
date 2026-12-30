import { stateLabel } from "./Editor.web";
import { useMemo, useState } from "react";
import { ecgSvg } from "../monitor/signals";
import type { Entry } from "../workflow/types";
import { duration, evidence, objectiveText, objectives, roleNames, vitalText, type Props, type StaffExercise } from "./display";
import { Icon, Modal } from "./Kit.web";

export type StaffProps = Props & { session: StaffExercise };

function Tracing({entry, close}: {entry: Entry; close:()=>void}) {
  const uri = useMemo(() => "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(ecgSvg(entry.trace!, entry.createdAt)), [entry]);
  return <Modal title="Optaget EKG" close={close}>
    <img alt="Simuleret 12-aflednings-EKG" width="100%" src={uri}/>
    <a className="cf-link" href={uri} download={"oevelses-ekg-"+entry.createdAt+".svg"}>Hent øvelseskurven</a>
  </Modal>;
}

function origin(e: Entry) {
  return roleNames[e.role] + (e.role === "INSTRUCTOR_LEAD" ? "" : " · " + e.uid.slice(-5));
}

export function Log({view, session, send, pending, connected}: StaffProps) {
  const [correct, setCorrect] = useState<Entry>();
  const [tracing, setTracing] = useState<Entry>();
  const [who, setWho] = useState("");
  const sorted = [...session.events].sort((a,b) => a.revision - b.revision);
  const corrected = new Set(sorted.map(e => e.corrects).filter(Boolean));
  const shown = sorted.filter(e => !who || e.role === who);
  return <>
    <div className="cf-row cf-between">
      <h3>Tidslinje</h3>
      <select aria-label="Filtrér tidslinje" value={who} onChange={e => setWho(e.target.value)}>
        <option value="">Alle kilder</option>
        {Object.entries(roleNames).map(([v,n]) => <option value={v} key={v}>{n}</option>)}
      </select>
    </div>
    {!shown.length && <p className="cf-muted">Ingen registreringer her endnu.</p>}
    <ol className="cf-log">
      {shown.map(e => {
        const excluded = corrected.has(e.eventId);
        const original = e.corrects && sorted.find(v => v.eventId === e.corrects);
        return <li key={e.eventId}>
          <time>{duration(e.elapsedMs)}</time>
          <div>
            <small>{origin(e)}{e.assessment ? " · vurdering" : ""} · #{e.revision}</small>
            {excluded ? <><s>{e.label}</s> · Fejlregistreret</> : <strong>{e.label}</strong>}
            {original && <span> · #{original.revision} {original.label}</span>}
            {e.values && <p>{vitalText(e.values)}</p>}
            {e.stateChange && <p className="cf-accent">Tilstand · {e.stateChange.split(" → ").map(id => {
              const state = session.scenario.states.find(s => s.id === id);
              return state ? stateLabel(session.scenario, state) : id;
            }).join(" → ")}</p>}
            {e.feedback && <p>{e.feedback}</p>}
            {e.trace && <button className="cf-link" onClick={() => setTracing(e)}>Vis optaget EKG</button>}
          </div>
          {e.correctable && !excluded && session.status !== "ARCHIVED" &&
            (view.role === "INSTRUCTOR_LEAD" || e.uid === view.uid) &&
            <button className="cf-icon" aria-label={"Ret registrering "+e.revision} onClick={() => setCorrect(e)}><Icon name="correct"/></button>}
        </li>;
      })}
    </ol>
    {tracing && <Tracing entry={tracing} close={() => setTracing(undefined)}/>}
    {correct && <Modal title="Markér som fejlregistreret?" close={() => setCorrect(undefined)}>
      <p>{duration(correct.elapsedMs)} · {correct.label}</p>
      <p>Registreringen udgår af måloversigten. Tidslinjen bevares, og ændringer i patientens tilstand skal rettes manuelt.</p>
      <button className="cf-primary" disabled={pending || !connected} data-testid="confirm" onClick={() => {
        setCorrect(undefined);
        void send({type:"correct",eventId:correct.eventId});
      }}>Markér fejl</button>
    </Modal>}
  </>;
}

export function Goals({session, send, connected, pending}: StaffProps) {
  const goals = objectives(session.scenario, session.hlrMode);
  const canAssess = session.status === "ACTIVE" || session.status === "PAUSED" || session.status === "FINISHED";
  return <>
    <h3>Læringsmål</h3>
    <p className="cf-muted">{goals.length
      ? "Gennemgå handling, kilde og tidspunkt. Brug din egen vurdering til at vælge, hvad I skal drøfte."
      : "Åben øvelse. Gennemgå de aftalte mål ud fra tidslinjen."}</p>
    {goals.map((goal, i) => {
      const {observation, assessment, assessor} = evidence(session.events, goal.actionId);
      const target = goal.recommendedBeforeSec ?? goal.mustBeforeSec;
      return <div key={i} className="cf-goal">
        <b>{goal.importance === "FORBIDDEN" ? "Undgå " : ""}{objectiveText(goal)}</b>
        <p>{observation ? origin(observation) + " · " + duration(observation.elapsedMs) : "Ikke registreret"}
          {target != null && <> · Casemål {duration(target * 1000)}</>}</p>
        <div className="cf-row cf-wrap">
          <small>Vurdering{assessor && " · " + roleNames[assessor]}</small>
          {canAssess ? <div className="cf-choice">
            <button aria-pressed={assessment === "observed"} data-testid={"assessment-"+goal.actionId}
              disabled={!connected || pending || assessment==="observed"}
              onClick={() => void send({type:"assess",actionId:goal.actionId,assessment:"observed"})}>Observeret</button>
            <button aria-pressed={assessment === "discuss"} disabled={!connected || pending || assessment==="discuss"}
              onClick={() => void send({type:"assess",actionId:goal.actionId,assessment:"discuss"})}>Drøft</button>
          </div> : <strong>{assessment === "observed" ? "Observeret" : assessment === "discuss" ? "Drøft" : "—"}</strong>}
        </div>
      </div>;
    })}
    <h3>Fælles refleksion</h3>
    <p>Hvilke fund fik jer til at ændre plan? Vælg et tidspunkt i forløbet, og aftal én ting at øve igen.</p>
  </>;
}
