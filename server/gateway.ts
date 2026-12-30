import {createHash,randomBytes} from 'node:crypto'
import { joinSessionCore } from '../src/application/session/sessionCore'
import { monitorView } from '../src/monitor/device'
import type { Command, Role, Summary, Workspace } from '../src/workflow/types'
import { elapsed, operate, prepare, summary, type Exercise, type RecordRow } from './exercise'
import { catalogue, check, Denial } from './scenarios'
import type { Batch, Storage } from './storage'

type Invite={role:Role,expiresAt:number,leadVersion:number,claimedBy?:string}
type Receipt={uid:string,digest:string,revision:number,invite?:Workspace['invite']}
export interface Identity {
  uid:string
  staff?:{organisationId:string,trainingSessionId:string}
}
export interface RequestBody {
  sessionId?:string
  patientId?:string
  eventId?:string
  revision?:number
  command?:Command|{type:'join',token:string}
  actor?:string
  knownRevision?:number
}
type Result=Workspace & {unchanged?:boolean,ack?:{eventId:string,revision:number,status:'ACCEPTED'|'DUPLICATE'}}
const sha=(s:string)=>createHash('sha256').update(s).digest('hex')
const historyPath=(owner:string,organisation:string,training:string)=>
  'simulationHistory/'+sha(JSON.stringify([owner,organisation,training]))+'/exercises'
const valid=(s:unknown):s is string=>typeof s==='string'&&/^[a-zA-Z0-9_-]{16,96}$/.test(s)
const disconnected={connected:false,received:0,pending:0,failed:0}
export function guestIdentity(proof:string,sessionId?:string):Identity{
  check(valid(sessionId)&&valid(proof)&&proof.length>=32,401)
  return {uid:'guest_'+sha(sessionId+'|'+proof).slice(0,40)}
}
export interface Authorizer {
  (tx:Batch,run?:Exercise):Promise<number>
}

export async function gateway(store:Storage,identity:Identity,request:RequestBody,authorize:Authorizer,clock=Date.now):Promise<Result>{
  const {uid,staff}=identity
  const {command:c,eventId}=request
  const creating=c?.type==='create',joining=c?.type==='join'
  const id=creating?eventId:request.sessionId
  check(!c||typeof c.type==='string')
  check(!request.actor||request.actor===uid,403)
  check(!c||creating||joining||!!request.actor,403)
  if(!c && id===undefined){
    check(staff,403)
    return store.run(async tx=>{
      await authorize(tx)
      const history=(await tx.list<Summary>(historyPath(uid,staff.organisationId,staff.trainingSessionId),'updatedAt')).reverse()
      return {uid,role:'INSTRUCTOR_LEAD',catalogue,history,now:clock()}
    })
  }
  check(valid(id))
  if(c)check(valid(eventId))
  const root='simulationSessions/'+id
  const truth=root+'/instructorTruth/current'
  const result=await store.run<Result>(async tx=>{
    let run=await tx.read<Exercise>(truth)
    const leadVersion=await authorize(tx,run)
    const now=Math.max(clock(),run?.updatedAt??0)
    if(creating){
      check(staff&&eventId===id&&request.sessionId===undefined,403)
      if(!run)run=prepare(id,uid,staff.organisationId,staff.trainingSessionId,c.setup,now)
    }
    check(run,404,'Øvelsen findes ikke længere.')
    const {core}=run
    check(core.sessionId===id&&core.fictional&&core.schemaVersion===1,403)
    if(staff)check(core.organisationId===staff.organisationId&&run.trainingSessionId===staff.trainingSessionId,403)
    const member=core.members[uid]
    if(!joining)check(member?.active,403)
    if(member&&uid!==core.leadInstructorUid)check(run.admissions[uid]===leadVersion,403)
    if(member)check(member.active&&Boolean(staff)===member.role.startsWith('INSTRUCTOR_'),403)
    const result:Result={uid,role:member?.role,now,catalogue:[],history:[]}
    const presence=root+'/presence/'+uid
    const seen=await tx.read<{at:number}>(presence)
    if(c&&eventId){
      const path=root+'/acknowledgements/'+eventId
      const previous=await tx.read<Receipt>(path)
      const digest=sha(JSON.stringify({c,patientId:request.patientId,revision:request.revision}))
      if(previous){
        check(member?.active&&previous.uid===uid&&previous.digest===digest,409,'Handlings-id er allerede brugt.')
        result.ack={status:'DUPLICATE',eventId,revision:previous.revision}
        if(previous.invite&&previous.invite.expiresAt>now)result.invite=previous.invite
      }else{
        const open=!['FINISHED','ARCHIVED'].includes(core.lifecycle)
        const revision=run.revision+1
        if(creating)check(revision===1,409)
        else if(!joining){
          check(request.patientId===core.fictionalPatientId&&request.actor===uid,403)
          check(request.revision===run.revision,409,'Øvelsen er ændret. Kontrollér forløbet før en ny handling.')
        }
        let label=''
        if(joining){
          check(valid(c.token)&&open,403)
          const ticket=root+'/invitations/'+sha(c.token)
          const invitation=await tx.read<Invite>(ticket)
          check(invitation&&invitation.leadVersion===leadVersion&&!invitation.claimedBy&&invitation.expiresAt>now&&!member,403)
          const {role}=invitation
          check(staff?role==='INSTRUCTOR_ASSISTANT':role==='MONITOR_DEVICE'||role==='LEARNER_UNIT',403)
          try{run.core=joinSessionCore(core,{uid,role,active:true,joinedAtEpochMs:now})}
          catch{throw new Denial(409,'Ingen ledige pladser til denne rolle.')}
          run.admissions[uid]=leadVersion
          tx.put(ticket,{...invitation,claimedBy:uid})
          result.role=role
          label='Tilsluttet · '+uid.slice(-6)
        }else if(c.type==='invite'){
          check(member.role==='INSTRUCTOR_LEAD'&&open&&['INSTRUCTOR_ASSISTANT','LEARNER_UNIT','MONITOR_DEVICE'].includes(c.role),403)
          const token=randomBytes(32).toString('base64url')
          const expiresAt=now+10*60*1000
          tx.put(root+'/invitations/'+sha(token),{role:c.role,expiresAt,leadVersion})
          const role=c.role==='INSTRUCTOR_ASSISTANT'?'assistant':c.role==='LEARNER_UNIT'?'learner':'defib'
          result.invite={role:c.role,expiresAt,url:'/join?sessionId='+id+'&role='+role+'#'+token}
          label='Invitation oprettet · '+({defib:'monitor',learner:'elev',assistant:'assistent'})[role]
        }else if(creating)label='Fiktiv øvelse oprettet'
        const row:RecordRow={revision,entry:{eventId,elapsedMs:elapsed(run,now),createdAt:now,revision,role:result.role,uid,label}}
        if(c.type==='correct'){
          check(staff&&core.lifecycle!=='ARCHIVED'&&valid(c.eventId),403)
          const before=(await tx.read<RecordRow>(root+'/events/'+c.eventId))?.entry
          check(before?.correctable&&(before.uid===uid||member.role==='INSTRUCTOR_LEAD'),403)
          const marker=root+'/corrections/'+c.eventId
          check(!(await tx.read(marker)),409)
          row.entry.corrects=c.eventId
          row.entry.label='Rettet · '+before.label
          tx.put(marker,{eventId})
        }else if(!label && !joining)operate(run,row,c)
        run.revision=revision
        run.updatedAt=now
        if(row.capture&&tx.stage)await tx.stage(id,{organisationId:core.organisationId,trainingSessionId:run.trainingSessionId,fictionalPatientId:core.fictionalPatientId},row.capture,revision)
        const receipt:Receipt={uid,digest,revision,...(result.invite&&{invite:result.invite})}
        tx.put(path,receipt)
        tx.put(root+'/events/'+eventId,row)
        tx.put(truth,run)
        tx.put(root,{schemaVersion:1,fictional:true,sessionId:id,revision,createdAt:run.createdAt,updatedAt:now,status:run.core.lifecycle})
        tx.put(historyPath(core.leadInstructorUid,core.organisationId,run.trainingSessionId)+'/'+id,summary(run))
        result.ack={eventId,revision,status:'ACCEPTED'}
      }
    }
    // Reads after writes are deliberately outside the Firestore transaction.
    const {role}=result
    const closed=['FINISHED','ARCHIVED'].includes(run.core.lifecycle)
    const publicSummary={...summary(run),title:'Fiktiv øvelse',caseId:''}
    const session:NonNullable<Workspace['session']>={
      ...(staff?summary(run):publicSummary),patientId:core.fictionalPatientId,revision:run.revision,
      elapsedMs:elapsed(run,now),members:[],events:[],relay:disconnected,
      blsOnly:run.scenario.category==='HLR'&&core.hlrMode==='BLS'
    }
    if(staff){
      session.scenario=run.scenario
      session.patient=run.state.patient
      session.rhythm=run.rhythm
      if(role==='INSTRUCTOR_LEAD')session.setup=run.setup
      session.members=Object.values(run.core.members).filter(m=>m.active).map(m=>({uid:m.uid,role:m.role,online:m.uid===uid}))
    }else if(role==='MONITOR_DEVICE'){
      session.monitor=closed?monitorView(null,{},null):monitorView(run.devices[uid],run.state.patient.vitals,run.rhythm)
    }
    if(!closed&&(!seen||seen.at<now-9000))tx.put(presence,{at:now})
    result.session=session
    return result
  })
  const session=result.session!
  if(staff||result.role==="LEARNER_UNIT"){
    const same=request.knownRevision===session.revision
    const {events,presence}=await store.run(async tx=>{
      const events=same?[]:(await tx.list<RecordRow>(root+'/events','revision')).filter(r=>r.revision<=session.revision).map(r=>r.entry)
      const presence=await Promise.all(session.members.map(m=>tx.read<{at:number}>(root+'/presence/'+m.uid)))
      return {events,presence}
    })
    if(same)result.unchanged=true
    session.events=staff?events:events.filter(e=>e.uid===uid&&e.actionId).map(({eventId,elapsedMs,createdAt,revision,role,uid,label,actionId})=>({eventId,elapsedMs,createdAt,revision,role,uid,label,actionId}))
    session.members.forEach((m,i)=>{m.online=(presence[i]?.at??0)>result.now-25000})
  }
  if(store.deliver&&(staff||result.role==='MONITOR_DEVICE')){
    try{session.relay=await store.deliver(id)}
    catch{session.relay={...disconnected,failed:1}}
  }
  return result
}
