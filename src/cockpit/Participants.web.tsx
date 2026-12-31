import { useState } from "react";
import QRCode from "react-native-qrcode-svg";
import type { Workspace } from "../workflow/types";
import { roleNames, type Exercise } from "./display";
import { Icon, Modal } from "./Kit.web";
import type { StaffProps } from "./Log.web";

export function Relay({relay}: Pick<Exercise,"relay">) {
  return <div className="cf-relay" role="status">
    <strong>PPJ · {relay.connected ? "Tilsluttet" : relay.failed ? "Forbindelsesfejl" : "Ikke tilsluttet"}</strong>
    {(relay.connected || relay.failed > 0 || relay.pending > 0) ?
      <p data-testid="relay">{relay.received} modtaget · {relay.pending} afventer · {relay.failed} fejlet</p> :
      <p>Øvelsen fungerer selvstændigt. Forbind via en godkendt øvelse med tildelt enhed i PPJ.</p>}
    {relay.failed > 0 && <p className="cf-warn">Kontrollér tildeling og kvitteringer i PPJ, inden I fortsætter.</p>}
  </div>;
}

function Invitation({invite}: {invite: NonNullable<Workspace["invite"]>}) {
  const [copy, status] = useState("Kopiér");
  const [qr, toggle] = useState(false);
  const url = new URL(invite.url, window.location.origin).href;
  return <div className="cf-invite">
    <b>Engangslink · {roleNames[invite.role]} · Udløber kl. {new Date(invite.expiresAt).toLocaleTimeString("da-DK")}</b>
    <p>{invite.role==="INSTRUCTOR_ASSISTANT" ?
      "Kræver egen Portal-adgang til samme øvelse." :
      "Åbn linket i en separat browser på deltagerens enhed."}</p>
    <div className="cf-row">
      <input data-testid="invite-url" aria-label="Engangslink" value={url} readOnly onFocus={e => e.target.select()}/>
      <button onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          status("Kopieret");
        } catch { status("Kopiér selv"); }
      }}><Icon name="copy"/>{copy}</button>
      <button aria-expanded={qr} onClick={() => toggle(!qr)}>QR</button>
    </div>
    {qr && <div className="cf-qr"><QRCode value={url} size={184} quietZone={8}/></div>}
  </div>;
}

export function Participants({view, send, pending, connected, session}: StaffProps) {
  const [remove, setRemove] = useState<string>();
  const lead = view.role === "INSTRUCTOR_LEAD";
  const member = session.members.find(m => m.uid === remove);
  const locked = !connected || pending;
  return <>
    <h3 className="cf-row"><Icon name="team"/> Deltagere og enheder</h3>
    {session.members.map(m =>
      <div key={m.uid} className="cf-row cf-member">
        <span className={"cf-dot" + (m.online && connected ? "" : " cf-off")}/>
        <b>{roleNames[m.role]} {m.uid === view.uid ? "· dig" : "· "+m.uid.slice(-5)}</b>
        <small>{connected && m.online ? "Online" : "Ingen kontakt"}</small>
        {lead && m.uid !== view.uid && <button className="cf-link" disabled={locked} onClick={() => setRemove(m.uid)}>Fjern</button>}
      </div>)}
    {lead && <>
      <div className="cf-row cf-wrap cf-invitations">
        {(["MONITOR_DEVICE","LEARNER_UNIT","INSTRUCTOR_ASSISTANT"] as const).map(role =>
          <button key={role} data-testid={"invite-"+role} disabled={locked} onClick={() => void send({type:"invite",role})}>
            <Icon name={role === "MONITOR_DEVICE" ? "monitor" : "plus"}/>
            Invitér {roleNames[role].toLocaleLowerCase("da")}
          </button>)}
      </div>
      {view.invite && view.invite.expiresAt > view.now && <Invitation key={view.invite.url} invite={view.invite}/>}
    </>}
    <Relay relay={session.relay}/>
    {member && <Modal title="Fjern adgang?" close={() => setRemove(undefined)}>
      <p>{roleNames[member.role]} · {member.uid.slice(-5)} vil miste adgangen til denne øvelse.</p>
      <button className="cf-primary" disabled={locked} data-testid="confirm" onClick={() => {
        setRemove(undefined);
        void send({type:"revoke",uid:member.uid});
      }}>Fjern adgang</button>
    </Modal>}
  </>;
}
