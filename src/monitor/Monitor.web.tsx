import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  jouleOptions, measurements, type Capture, type DeviceCommand, type Kind,
  type MonitorView, type Sensor,
} from "./device";
import { ecgSvg } from "./signals";
import { reading, Wave } from "./Wave.web";
import { monitorCss } from "./style";

export interface MonitorProps {
  view: MonitorView;
  sessionId: string;
  patientId: string;
  deviceId: string;
  now: number;
  elapsedMs: number;
  status: string;
  active: boolean;
  connected: boolean;
  pending: boolean;
  send: (command: DeviceCommand) => Promise<unknown>;
  onExit: () => void;
}

const paths = {
  power: "M12 2v10 M6.2 5.2a9 9 0 1 0 11.6 0",
  back: "M15 5l-7 7 7 7",
  shock: "M14 2 4.5 14H11l-1 8 9.5-12H13z",
  close: "M5 5l14 14M19 5 5 19",
  sensor: "M5 3v5m6-5v5M3 8h10v2a5 5 0 0 1-10 0zM8 15v2a4 4 0 0 0 8 0v-5a4 4 0 0 1 4-4h1",
  history: "M3 10a9 9 0 1 1 2 8M3 4v6h6M12 7v5l3 2",
  monitor: "M2 12h5l2-7 4 14 3-10 2 3h4",
};
function Icon({ name }: { name: keyof typeof paths }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.9" aria-hidden="true">
    <path d={paths[name]}/>
  </svg>;
}

const kinds = Object.keys(measurements) as Kind[];
const channels: Sensor[] = ["ecg", "pleth", "capno"];
const sensorNames = { ecg: "EKG · II", pleth: "SpO₂ · Pleth", capno: "EtCO₂ · Kapnogram" };
const statuses: Record<string, string> = {
  PREPARING: "Under forberedelse", OPEN: "Afventer start", ACTIVE: "I gang", PAUSED: "Pause",
  FINISHED: "Afsluttet", ARCHIVED: "Arkiveret",
};
const timestamp = (at?: number) => at == null ? "Ikke målt"
  : new Date(at).toLocaleTimeString("da-DK", { hour12: false }).replaceAll(".", ":");
function duration(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
}
function describe(kind: Kind, capture?: Capture) {
  const v = capture?.values;
  switch (kind) {
    case "SAT": return reading(v?.spo2) + " % · Puls " + reading(v?.hr) + "/min";
    case "ETCO2": return reading(v?.etco2) + " kPa · RF " + reading(v?.rr) + "/min";
    case "NIBP": return reading(v?.btSys) + "/" + reading(v?.btDia);
    case "BS": return reading(v?.bs);
    case "TEMP": return reading(v?.temp);
    case "EKG12": return capture?.trace ? "Optaget" : "—";
  }
}

function FrozenEcg({ shot }: { shot: Capture }) {
  if (!shot.trace) return null;
  const src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(ecgSvg(shot.trace, shot.at));
  return <div className="cfm-strip">
    <div><img src={src} alt="Gemt simuleret 12-aflednings-EKG"/></div>
    <a href={src} download={`simulation-ekg-${shot.at}.svg`}>Hent EKG som SVG</a>
  </div>;
}

export function Monitor(props: MonitorProps) {
  // All local state, including in-flight ownership, dies with this assignment.
  return <DevicePanel key={JSON.stringify([props.sessionId, props.patientId, props.deviceId])} {...props}/>;
}

function DevicePanel({
  view, now, elapsedMs, active, status, connected, pending, send, onExit, sessionId,
}: MonitorProps) {
  const { phase, operation, captures } = view;
  const powered = phase !== "off";
  const [owner] = useState(() => crypto.randomUUID());
  const [panel, setPanel] = useState<"sensors" | "history" | "ecg" | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [energy, setEnergy] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState<DeviceCommand["op"] | null>(null);
  const [cancel, setCancel] = useState<"power" | "cancel" | null>(null);
  const mounted = useRef(false);
  const inFlight = useRef(false);
  const completed = useRef("");
  const available = active && connected;
  const waiting = pending || !!sending;
  const canStart = available && powered && !operation && !waiting && !cancel;
  const charging = operation?.kind === "CHARGE";
  const charged = phase === "charged";
  const interrupted = !!operation && (operation.owner !== owner || now >= operation.expiresAt ||
    (!charged && now >= operation.dueAt + 10000));
  const progress = operation ? Math.min(1, Math.max(0,
    (now - operation.startedAt) / (operation.dueAt - operation.startedAt))) : 0;
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (panel && powered && dialog.current && !dialog.current.open) dialog.current.showModal();
    if (!powered || !active) setPanel(null);
  }, [panel, powered, active]);

  // A local interlock covers consecutive clicks before React commits the pending state.
  // Never publish speculative success. The next server projection is the only result.
  const issue = useCallback((command: DeviceCommand) => {
    if (!available || pending || inFlight.current || !mounted.current) return;
    inFlight.current = true;
    setSending(command.op);
    setError("");
    void send(command).catch((e: unknown) => {
      if (mounted.current) setError(e instanceof Error ? e.message : "Handlingen blev ikke bekræftet");
    }).finally(() => {
      inFlight.current = false;
      if (mounted.current) setSending(null);
    });
  }, [available, pending, send]);

  // The host updates authoritative time. There is no delayed writer. Only this
  // mount can complete its own operation, and cancel always wins before commit.
  useEffect(() => {
    if (waiting || !available) return;
    if (cancel) {
      setCancel(null);
      if (operation) completed.current = operation.id;
      if (cancel === "power" && powered) issue({ op: "power", on: false });
      else if (operation) issue({ op: "cancel", operationId: operation.id });
      return;
    }
    if (!operation || interrupted || charged || progress < 1 || completed.current === operation.id) return;
    completed.current = operation.id;
    issue({ op: "finish", operationId: operation.id });
  }, [waiting, available, cancel, operation, interrupted, charged, progress, issue, powered]);

  function stop(action: "power" | "cancel") {
    if (operation) completed.current = operation.id;
    setCancel(action);
  }

  const busy = pending || sending;
  const notice = !connected ? "Forbindelsen afbrudt · Værdier frosset"
    : !active ? statuses[status] || status
    : cancel ? "Afventer afbrydelse…"
    : error ? error
    : busy ? "Afventer bekræftelse…"
    : interrupted ? charging ? "Afbrudt · Vælg Aflad" : "Afbrudt · Vælg Annuller"
    : view.message;
  const locked = !available || !!cancel || sending === "shock";
  const shot = captures.EKG12;
  return <main className="cfm">
    <style>{monitorCss}</style>
    <div className="cfm-frame">
      <header className="cfm-head">
        <button type="button" className="cfm-back" onClick={onExit} aria-label="Forlad monitor"><Icon name="back"/></button>
        <div className="cfm-ident"><strong>SIMULATION</strong><span>Kun til træning</span></div>
        <span className="cfm-code">Øvelse · {sessionId.slice(-6).toUpperCase()}</span>
        <div className="cfm-clock">
          <span data-ok={connected && active}>{connected ? statuses[status] || status : "Offline"}</span>
          <strong>{duration(elapsedMs)}</strong>
        </div>
        <button type="button" className="cfm-power" disabled={locked || (!powered && waiting)}
          onClick={() => powered ? stop("power") : issue({ op: "power", on: true })}>
          <Icon name="power"/>{powered ? "Sluk" : "Tænd"}
        </button>
      </header>
      <div className="cfm-body">
        <div className="cfm-deck">
          <div className="cfm-glass">
            <div className="cfm-waves">
              {powered ? channels.map(sensor => <Wave key={sensor} sensor={sensor} view={view}
                running={available} elapsedMs={elapsedMs}/>) : <div className="cfm-sleep">
                  <Icon name="monitor"/><strong>Træningsmonitor</strong>
                  <span>{active ? "Vælg Tænd for at begynde" : "Afventer instruktøren"}</span>
                </div>}
            </div>
            <div className="cfm-spots">
              {(["NIBP", "BS", "TEMP"] as const).map(kind => <div key={kind}>
                <span>{measurements[kind].label} <small>{kind === "NIBP" ? "mmHg" : kind === "BS" ? "mmol/L" : "°C"}</small></span>
                <strong>{describe(kind, captures[kind])}</strong>
                <time>{timestamp(captures[kind]?.at)}</time>
              </div>)}
            </div>
            <div className="cfm-notice" data-warn={!!error || interrupted || !available || phase === "error"}
              data-charged={charged && !interrupted}>
              <span role="status">{notice}</span>
              {operation && !charged && !interrupted && !cancel &&
                <progress value={progress} max={1} aria-label="Forløb"/>}
              {operation && !charging && <button type="button" disabled={locked} onClick={() => stop("cancel")}>Annuller</button>}
            </div>
          </div>
          <div className="cfm-keys" aria-label="Målinger">
            {kinds.map(kind => <button key={kind} type="button" disabled={!canStart} data-current={operation?.kind === kind}
              onClick={() => issue({ op: "measure", kind, owner })}>{measurements[kind].label}</button>)}
          </div>
        </div>
        <aside className="cfm-rail">
          <div className="cfm-access">
            <button type="button" disabled={!canStart} onClick={() => setPanel("sensors")}><Icon name="sensor"/>Sensorer</button>
            <button type="button" disabled={!powered || !active} onClick={() => setPanel("history")}><Icon name="history"/>Målinger</button>
            <button type="button" disabled={!shot || !powered || !active} onClick={() => setPanel("ecg")}><Icon name="monitor"/>Vis EKG</button>
          </div>
          <div className="cfm-energy">
            <span>Manuel simulation</span>
            <label>
              <select aria-label="Energi i joule" disabled={!canStart}
                value={charging ? operation.joules : energy} onChange={e => setEnergy(e.target.value)}>
                <option value="">Vælg J</option>
                {jouleOptions.map(n => <option key={n} value={n}>{n} J</option>)}
              </select>
            </label>
            <button type="button" className="cfm-charge" disabled={!canStart || !energy}
              onClick={() => issue({ op: "charge", joules: Number(energy), owner })}>Oplad</button>
            <button type="button" className="cfm-discharge" disabled={locked || (!charging && sending !== "charge")}
              onClick={() => stop("cancel")}>Aflad</button>
            <button type="button" className="cfm-shock" disabled={locked || !charged || waiting || interrupted || !charging}
              onClick={() => charging && issue({ op: "shock", operationId: operation.id })}>
              <Icon name="shock"/>Simulér stød
            </button>
          </div>
        </aside>
      </div>
    </div>
    {panel && <dialog ref={dialog} onClose={() => setPanel(null)} aria-labelledby="cfm-panel">
      <header><strong id="cfm-panel">{panel === "sensors" ? "Simulerede sensorer" : panel === "ecg"
        ? "Gemt 12-aflednings-EKG" : "Seneste gemte målinger"}</strong>
        <button type="button" aria-label="Luk" onClick={() => setPanel(null)}><Icon name="close"/></button>
      </header>
      {panel === "sensors" && <>
        {channels.map(sensor => <label key={sensor}>{sensorNames[sensor]}
          <select value={view.sensors[sensor]} disabled={!canStart} onChange={e => issue({
            op: "sensor", sensor, quality: e.target.value as MonitorView["sensors"][Sensor],
          })}>
            <option value="connected">Tilsluttet</option>
            <option value="off">Frakoblet</option>
            <option value="artifact">Artefakt</option>
          </select>
        </label>)}
        <p>SpO₂ og EtCO₂ tilslutter sensoren ved måling. Kurverne er skematiske. AED, synkronisering og pacing er ikke tilgængelige.</p>
        <p role="status">{notice}</p>
      </>}
      {panel === "history" && <>
        <p>Liveværdier ændres med øvelsen. Her vises den seneste registrering af hver type.</p>
        {kinds.map(kind => {
          const value = captures[kind];
          return <div className="cfm-record" key={kind}>
            <span>{measurements[kind].label}</span>
            <b>{value && describe(kind, value)}{value && ({ NIBP: " mmHg", TEMP: " °C", BS: " mmol/L" } as Partial<Record<Kind, string>>)[kind]}</b>
            <time>{timestamp(value?.at)}</time>
          </div>;
        })}
      </>}
      {panel === "ecg" && shot && <FrozenEcg shot={shot}/>}
    </dialog>}
  </main>;
}
