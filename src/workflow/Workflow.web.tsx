import {useEffect,useRef,useState} from 'react'
import {Cockpit} from '../cockpit/Cockpit.web'
import {Monitor} from '../monitor/Monitor.web'
import {cleanupFailedPortalLaunch} from '../services/portalBridge'
import type {Workspace,Command} from './types'
import type {RequestBody} from '../../server/gateway'

type ResponseView=Workspace&{unchanged?:boolean,ack?:{eventId:string}}
type Props={guest?:boolean,join?:string,staffId?:string}
class Rejected extends Error{constructor(public status:number,message:string){super(message)}}
const panel:React.CSSProperties={color:'#fff',background:'#112b3a',font:'15px system-ui',padding:'12px 20px',borderRadius:14,boxShadow:'0 8px 20px #0005'}
const link:React.CSSProperties={color:'#70f3df',background:'none',border:0,fontWeight:700,fontSize:15,padding:12,cursor:'pointer'}

export function Workflow({guest=false,join,staffId}:Props){
  const [view,setView]=useState<Workspace>()
  const [now,setNow]=useState(0)
  const [pending,setPending]=useState(false)
  const [connected,setConnected]=useState(false)
  const [notice,setNotice]=useState('')
  const [failed,setFailed]=useState<RequestBody>()
  const [closed,setClosed]=useState('')
  const current=useRef<Workspace|undefined>(undefined)
  const mounted=useRef(false),busy=useRef(false),seq=useRef(0),last=useRef(0)
  const proof=useRef('')
  const reading=useRef(false)
  const controllers=useRef(new Set<AbortController>())
  const storeKey='cf:guest:'+join
  const sendRef=useRef<(body:RequestBody,refresh?:boolean)=>Promise<void>>(async()=>{})
  const contextRef=useRef<string|undefined>(undefined)

  function clear(){
    ++seq.current
    controllers.current.forEach(c=>c.abort())
    current.current=undefined
    setView(undefined)
    setConnected(false)
    setFailed(undefined)
  }
  async function exit(){
    mounted.current=false
    clear()
    if(guest)sessionStorage.removeItem(storeKey)
    setClosed('Du har forladt øvelsen.')
    if(!guest&&!process.env.EXPO_PUBLIC_CF_REHEARSAL)await cleanupFailedPortalLaunch()
  }
  async function request(body:RequestBody,refresh=false){
    if(!mounted.current||busy.current||(refresh&&reading.current))return
    const write=!!body.command
    const stamp=++seq.current
    const controller=new AbortController()
    controllers.current.add(controller)
    if(refresh)reading.current=true
    else{busy.current=true;setPending(true);setNotice('')}
    const timeout=setTimeout(()=>controller.abort(),12000)
    try{
      const response=await fetch('/api/simulation',{method:'POST',credentials:'same-origin',cache:'no-store',
        headers:{'Content-Type':'application/json','X-CF-App':'simulation-v1',...(guest&&{'X-CF-Device':proof.current})},
        signal:controller.signal,body:JSON.stringify(body)})
      const data=await response.json()
      if(!response.ok)throw new Rejected(response.status,data.message)
      const next:ResponseView=data
      if(write&&next.ack?.eventId!==body.eventId)throw new Error('Manglende kvittering')
      if(!mounted.current||seq.current!==stamp)return
      if((staffId&&next.uid!==staffId)||(current.current&&next.uid!==current.current.uid))throw new Rejected(403,'Kontoen er ændret.')
      const previous=current.current
      if(next.session&&previous?.session?.sessionId===next.session.sessionId){
        if(next.unchanged)next.session.events=previous.session.events
        if(!next.invite&&previous.invite&&previous.invite.expiresAt>next.now&&
           previous.session.members.length===next.session.members.length&&
           !['FINISHED','ARCHIVED'].includes(next.session.status))next.invite=previous.invite
      }
      if(next.invite)next.invite.url=new URL(next.invite.url,location.origin).href
      if(body.command?.type==='join')sessionStorage.removeItem('cf:ticket:'+join)
      contextRef.current=next.session?.sessionId
      last.current=Date.now()
      current.current=next
      setNow(next.now)
      setConnected(true)
      setView(next)
      if(!refresh)setFailed(undefined)
      if(!join){
        const key='cf:last:'+next.uid
        if(next.session)sessionStorage.setItem(key,next.session.sessionId)
        else if(!refresh&&body.actor)sessionStorage.removeItem(key)
      }
    }catch(error){
      if(!mounted.current||stamp!==seq.current)return
      if(error instanceof Rejected&&error.status<500){
        setFailed(undefined)
        if([401,403,404].includes(error.status)){
          clear()
          setClosed(error.status===404?'Øvelsen findes ikke længere.':'Adgang udløbet eller afvist. Åbn en ny invitation eller start igen via Portal.')
        }else{
          setNotice(error.message)
          if(error.status===409)setConnected(false)
        }
      }else{
        setConnected(false)
        if(!refresh){
          setFailed(body)
          setNotice(write?'Handlingen er ikke bekræftet. Kontrollér forløbet, eller prøv igen med samme id.':'Kunne ikke hente øvelsen.')
        }
      }
      if(body.command?.type==='device')throw new Error('Ingen bekræftelse. Kontrollér monitoren.')
    }finally{
      clearTimeout(timeout)
      controllers.current.delete(controller)
      if(refresh)reading.current=false
      else{busy.current=false;if(mounted.current)setPending(false)}
    }
  }
  sendRef.current=request
  useEffect(()=>{
    mounted.current=true
    async function boot(){
      if(guest){
        proof.current=sessionStorage.getItem(storeKey)??crypto.randomUUID()+crypto.randomUUID()
        sessionStorage.setItem(storeKey,proof.current)
      }
      if(join){
        const token=sessionStorage.getItem('cf:ticket:'+join)
        const key='cf:invite:'+join
        let eventId=sessionStorage.getItem(key)
        if(!eventId){eventId=crypto.randomUUID();sessionStorage.setItem(key,eventId)}
        await sendRef.current({sessionId:join,...(token&&{eventId,command:{type:'join',token}})})
      }else{
        await sendRef.current({})
        const uid=current.current?.uid
        const saved=uid&&sessionStorage.getItem('cf:last:'+uid)
        if(saved&&current.current?.history.some(s=>s.sessionId===saved))await sendRef.current({sessionId:saved,actor:uid})
      }
    }
    const timer=setTimeout(()=>void boot().catch(()=>setClosed('Denne browser tillader ikke sikker sessionslagring.')),0)
    function poll(){
      const v=current.current
      if(!v||document.hidden||!navigator.onLine||busy.current)return
      if(v.session)void sendRef.current({sessionId:v.session.sessionId,actor:v.uid,knownRevision:v.session.revision},true)
      else if(Date.now()-last.current>30000)void sendRef.current({actor:v.uid},true)
    }
    function offline(){setConnected(false)}
    function reconnect(){last.current=0;setConnected(false);poll()}
    function visibility(){if(!document.hidden)reconnect()}
    const tick=setInterval(()=>{
      const latest=current.current
      if(!latest||!last.current)return
      const delta=Math.max(0,Date.now()-last.current)
      if(latest.session&&delta>10000)setConnected(false)
      if(latest.session&&delta<10000)setNow(latest.now+delta)
    },160)
    const interval=setInterval(poll,1500)
    window.addEventListener('offline',offline)
    window.addEventListener('online',reconnect)
    document.addEventListener('visibilitychange',visibility)
    const sequence=seq
    const handles=controllers.current
    return ()=>{
      mounted.current=false
      ++sequence.current
      handles.forEach(c=>c.abort())
      clearInterval(tick);clearInterval(interval);clearTimeout(timer)
      window.removeEventListener('offline',offline);window.removeEventListener('online',reconnect)
      document.removeEventListener('visibilitychange',visibility)
    }
  },[guest,join,storeKey])

  async function send(command:Command){
    const v=current.current
    if(!v||!connected||busy.current||failed)return
    if(command.type==='home')return request({actor:v.uid})
    if(command.type==='open')return request({actor:v.uid,sessionId:command.sessionId})
    const s=v.session
    return request({eventId:crypto.randomUUID(),command,actor:v.uid,
      ...(command.type!=='create'&&s&&{sessionId:s.sessionId,patientId:s.patientId,revision:s.revision})})
  }
  const session=view?.session
  const elapsedMs=(session?.elapsedMs??0)+(session?.status==='ACTIVE'?Math.max(0,now-(view?.now??0)):0)
  const online=connected&&!failed
  const deviceCommand=failed?.command?.type==='device'
  if(closed)return <main style={panel}>{closed} {!guest&&<a style={link} href="/">Til startsiden</a>}</main>
  return <>
    {view&&session?.monitor?<Monitor sessionId={session.sessionId} patientId={session.patientId} deviceId={view.uid}
      view={session.monitor} active={session.status==='ACTIVE'} status={session.status} now={now}
      elapsedMs={elapsedMs} connected={online} pending={pending} send={command=>send({type:'device',command})} onExit={()=>void exit()}/>:
      view?<Cockpit view={view} send={send} connected={online} elapsedMs={elapsedMs} pending={pending} onExit={()=>void exit()}/>:
      <div style={panel}>Henter øvelse…</div>}
    {notice&&<div role="alert" style={{...panel,position:'fixed',bottom:14,left:'50%',transform:'translateX(-50%)',width:'min(94%,560px)',boxSizing:'border-box',zIndex:999}}>
      {notice}
      {failed&&!deviceCommand&&<button style={link} disabled={pending} onClick={()=>void request(failed)}>Prøv igen</button>}
      {view&&<button style={link} disabled={pending} onClick={()=>{setFailed(undefined);setNotice('');void request({sessionId:contextRef.current,actor:view.uid})}}>{failed?'Kontrollér status':'Luk'}</button>}
    </div>}
  </>
}
