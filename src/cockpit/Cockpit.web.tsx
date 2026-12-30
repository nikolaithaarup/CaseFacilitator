import { actionById } from "./actions";
import { useState } from "react";
import type { Setup } from "../workflow/types";
import { da, duration, isClosed, phases, roleNames, type Exercise, type Props } from "./display";
import { stateLabel } from "./Editor.web";
import { CaseNotes, Icon, Modal, VitalStrip } from "./Kit.web";
import { Library } from "./Library.web";
import { Goals, Log, type StaffProps } from "./Log.web";
import { Participants, Relay } from "./Participants.web";
import { Progress, Registration } from "./Registration.web";
import "./cockpit.css";

function Header({view, onExit, pending, connected}: Props) {
  const status = view.session?.status;
  const phase = !status || status === "PREPARING" || status === "OPEN" ? 0 :
    status === "ACTIVE" || status === "PAUSED" ? 1 : 2;
  return <header className="cf-top">
    <div className="cf-row cf-between">
      <div className="cf-brand">
        <div><Icon name="pulse" size={25}/> Synapse<span>Facilitator</span></div>
        <small>{roleNames[view.role]} · Kun fiktiv simulation</small>
      </div>
      {view.role !== "LEARNER_UNIT" && <ol className="cf-steps">
        {["Forbered", "Afvikl", "Debrief"].map((item, index) =>
          <li key={item} aria-current={index === phase ? "step" : undefined}>
            <span>{index < phase ? <Icon name="check" size={13}/> : index + 1}</span>{item}
          </li>)}
      </ol>}
      <div className="cf-row cf-account">
        <small aria-live="polite">
          <span className={"cf-dot" + (connected && !pending ? "" : " cf-off")}/>
          {!connected ? "Afbrudt" : pending ? "Afventer" : "Forbundet"}
        </small>
        <button className="cf-icon" aria-label="Log ud" title="Log ud" onClick={onExit}><Icon name="exit"/></button>
      </div>
    </div>
  </header>;
}

type Home = (template?:Setup)=>void;

function Controls({view, session, send, connected, pending, elapsedMs, home}: Props & {session:Exercise; home:Home}) {
  const [confirm, ask] = useState<"finish"|"archive">();
  const locked = !connected || pending;
  const lead = view.role === "INSTRUCTOR_LEAD";
  const {status} = session;
  const running = status === "ACTIVE" || status === "PAUSED";
  const next = {
    PREPARING: ["ready","Gør klar"], OPEN: ["start","Start øvelse"],
    ACTIVE: ["pause","Pause"], PAUSED: ["resume","Fortsæt"],
  } as const;
  const action = status !== "FINISHED" && status !== "ARCHIVED" && next[status];
  return <div className="cf-controls">
    <div className="cf-row">
      {lead && <button className="cf-icon" disabled={locked} aria-label="Casebibliotek" data-testid="home" onClick={() => home()}><Icon name="left"/></button>}
      <div className="cf-context">
        <span className="cf-kicker">{roleNames[view.role]} · Øvelse {session.sessionId.slice(-6)}
          {session.scenario?.category === "HLR" ? " · "+session.hlrMode : ""}</span>
        <h1>{session.title}</h1>
      </div>
      <div className="cf-clock">
        <time data-testid="timer">{duration(elapsedMs)}</time>
        <span data-testid="status">{phases[status]}</span>
      </div>
      {lead && action && <button className="cf-primary" disabled={locked} data-testid={action[0]}
        onClick={() => void send({type:action[0]})}>
        <Icon name={status === "ACTIVE" ? "pause" : status === "PREPARING" ? "check" : "play"} fill={status!=="PREPARING"}/>{action[1]}
      </button>}
      {lead && running && <button data-testid="finish" className="cf-stop" disabled={locked} onClick={() => ask("finish")}>
        <Icon name="stop" size={15} fill/> Afslut
      </button>}
      {lead && status === "FINISHED" && <button data-testid="archive" disabled={locked} onClick={() => ask("archive")}>
        <Icon name="archive"/> Arkivér
      </button>}
    </div>
    {confirm && <Modal title={confirm === "finish" ? "Afslut øvelsen?" : "Arkivér øvelsen?"} close={() => ask(undefined)}>
      <p>{confirm === "finish" ? "Øvelsen stopper for alle deltagere. I kan gennemgå tidslinjen og tilføje vurderinger i debriefingen."
        : "Debriefingen bliver låst. Du kan stadig læse den i historikken."}</p>
      <div className="cf-row">
        <button onClick={() => ask(undefined)}>Annullér</button>
        <button className="cf-primary" data-testid="confirm" disabled={locked} onClick={() => {
          ask(undefined);
          void send({type:confirm});
        }}>{confirm === "finish" ? "Ja, afslut" : "Ja, arkivér"}</button>
      </div>
    </Modal>}
  </div>;
}

function Patient({session}: StaffProps) {
  const {scenario, patient} = session;
  const {age,sex} = scenario.patientInfo;
  const {bs,temp,painNrs} = patient.vitals;
  return <section className="cf-patient">
    <div className="cf-row cf-between">
      <h2>{sex === "M" ? "Mand" : "Kvinde"} · {age} år</h2>
      <small>Patient {session.patientId.slice(-6)} · {stateLabel(scenario,patient)}</small>
    </div>
    <p className="cf-brief">{scenario.dispatchText}</p>
    <dl className="cf-abc">{Object.entries(patient.abcde).map(([k,v]) =>
      <div key={k}><dt>{k}</dt><dd>{v || "—"}</dd></div>)}</dl>
    <p>BS {da(bs)} mmol/L · Temp. {da(temp)} °C · NRS {da(painNrs)}</p>
    <p>EKG · {session.rhythm ?? "Intet mønster valgt"}</p>
    {!!scenario.transitions.length && <details>
      <summary>Aktive scenarieskift ({scenario.transitions.length})</summary>
      {scenario.transitions.map(t => {
        const from = scenario.states.find(s => s.id === t.fromStateId);
        const to = scenario.states.find(s => s.id === t.toStateId);
        return from && to ? <p key={t.id}>
          {stateLabel(scenario,from)} · {actionById.get(t.actionId)?.label} → {stateLabel(scenario,to)}
        </p> : null;
      })}
    </details>}
    {patient.extraInfo && <p className="cf-note">{patient.extraInfo}</p>}
    <CaseNotes scenario={scenario}/>
  </section>;
}

function Running(props:StaffProps) {
  const {session,view} = props;
  const [tab, select] = useState("register");
  const [showTeam, toggle] = useState(false);
  const [showPatient, expand] = useState(false);
  const lead = view.role === "INSTRUCTOR_LEAD";
  const monitors = session.members.filter(m => m.role === "MONITOR_DEVICE");
  const latest = session.events.at(-1);
  const tabs = {register:"Registrér", ...(lead ? {progress:"Forløb"} : {}), goals:"Mål", log:"Log"};
  return <>
    <div className="cf-row cf-between cf-line">
      <button className="cf-link" aria-expanded={showTeam} data-testid="connections" onClick={() => toggle(!showTeam)}>
        <Icon name="team"/> {session.members.filter(m=>m.online).length}/{session.members.length} online
        <Icon name="monitor"/> {monitors.filter(m=>m.online).length}/{monitors.length} monitorer
      </button>
      <small className={session.relay.failed ? "cf-warn" : ""}>PPJ · {session.relay.failed ? "Fejl" :
        session.relay.pending ? session.relay.pending + " afventer" : session.relay.connected ? "Tilsluttet" : "Fra"}</small>
    </div>
    {showTeam && <Participants {...props}/>}
    {session.status === "PAUSED" && <p className="cf-note">Øvelsen er sat på pause. I kan læse loggen og vurdere mål.</p>}
    <button className="cf-mobile cf-link cf-brief-toggle" aria-expanded={showPatient}
      onClick={() => expand(!showPatient)}><Icon name="pulse"/> {showPatient ? "Skjul" : "Vis"} patient og ABCDE</button>
    <div className={showPatient ? "cf-split" : "cf-split cf-collapsed"}>
      <Patient {...props}/>
      <section className="cf-work">
        <div className="cf-choice cf-tabs">
          {Object.entries(tabs).map(([k,label]) => <button key={k} aria-pressed={tab===k}
            data-testid={k} onClick={() => select(k)}>{label}</button>)}
        </div>
        {latest && tab !== "log" && <button className="cf-last" onClick={() => select("log")}>
          <time>{duration(latest.elapsedMs)}</time><span>{roleNames[latest.role]} · {latest.label}</span><Icon name="right" size={14}/>
        </button>}
        {tab === "register" && <Registration {...props}/>}
        {lead && tab === "progress" && <Progress {...props}
          key={JSON.stringify([session.patient.id,session.patient.vitals,session.rhythm])}/>}
        {tab === "log" && <Log {...props}/>}
        {tab === "goals" && <Goals {...props}/>}
      </section>
    </div>
  </>;
}

function Staff(props: StaffProps & {home:Home}) {
  const {session, home, pending, connected} = props;
  if (isClosed(session)) return <div className="cf-split">
    <section>
      <h2>Debriefing</h2>
      <small>{session.events.length} registreringer · Bekræftet {new Date(session.updatedAt).toLocaleString("da-DK")}</small>
      <Goals {...props}/>
      <CaseNotes scenario={session.scenario}/>
      <Relay relay={session.relay}/>
      {session.setup && <button className="cf-primary" disabled={pending || !connected}
        onClick={() => home(session.setup)}><Icon name="edit"/> Brug som skabelon</button>}
    </section>
    <section className="cf-work"><Log {...props}/></section>
  </div>;
  const preparing = session.status === "PREPARING" || session.status === "OPEN";
  return <>
    <VitalStrip values={session.patient.vitals}/>
    {preparing ? <div className="cf-split cf-preparing">
      <Patient {...props}/>
      <section className="cf-work">
        <h2>{session.status === "OPEN" ? "Klar til start" : "Klargøring"}</h2>
        <p>Brug øvelsen alene, eller opret ét link pr. deltager. Tidtagningen starter først ved start.</p>
        <Participants {...props}/>
        <details><summary>Læringsmål og fokus</summary><Goals {...props}/></details>
      </section>
    </div> : <Running {...props}/>}
  </>;
}

function ExerciseView(props: Props & {session:Exercise; home: Home}) {
  const {session,view} = props;
  return <>
    <Controls {...props}/>
    <main className="cf-main">
      {view.role === "LEARNER_UNIT" ? <section className="cf-learner">
        <h2>Elev · Patient {session.patientId.slice(-6)}</h2>
        {session.status === "ACTIVE" ? <Registration {...props}/> : <p>
          {isClosed(session) ? "Øvelsen er afsluttet." : session.status === "PAUSED" ? "Afvent genoptagelse." : "Afvent instruktørens start."}
        </p>}
      </section> : session.scenario && session.patient &&
        <Staff {...props} session={{...session,scenario:session.scenario,patient:session.patient}}/>}
    </main>
  </>;
}

function WorkspaceView(props: Props) {
  const {view:{session,role}, send} = props;
  const [template, setTemplate] = useState<Setup>();
  function home(setup?:Setup) {
    setTemplate(setup);
    void send({type:"home"});
  }
  return <div className="cf-app" key={session?.sessionId || "library"} lang="da">
    <Header {...props}/>
    {props.view.rehearsal && <div className="cf-rehearsal">Midlertidig demo · nulstilles ved servergenstart</div>}
    {session ? <ExerciseView {...props} session={session} home={home}/> :
      role === "INSTRUCTOR_LEAD" && <Library {...props} template={template}/>}
  </div>;
}

export function Cockpit(props: Props) {
  return <WorkspaceView key={props.view.uid+"."+props.view.role} {...props}/>;
}
