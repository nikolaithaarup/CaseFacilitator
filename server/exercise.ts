import {randomUUID} from 'node:crypto'
import type { CoreSession } from '../src/application/session/sessionCore'
import { moveSessionLifecycle, revokeSessionMember } from '../src/application/session/sessionCore'
import { AuthoritativeSimulationCore } from '../src/application/simulation/authoritativeCore'
import type { AuthoritativeSimulationEvent } from '../src/application/simulation/events'
import type { CaseScenario } from '../src/domain/cases/types'
import { createSimulationState } from '../src/domain/simulation/engine'
import type { SimulationState } from '../src/domain/simulation/types'
import { actionById } from '../src/cockpit/actions'
import { mapDefibEventToActionId } from '../src/utils/caseEvaluation'
import { applyDevice, invalidateDevice, type Device } from '../src/monitor/device'
import { buildCanonicalDeviceEvent, type CanonicalDeviceEvent } from '../src/integrations/deviceEvents'
import type { Command, Entry, Setup, Summary, Status } from '../src/workflow/types'
import { check, configure, Denial, validateAdjustment } from './scenarios'

export interface Exercise {
  core:CoreSession
  trainingSessionId:string
  scenario:CaseScenario
  setup:Setup
  state:SimulationState
  revision:number
  createdAt:number
  updatedAt:number
  runningSince:number|null
  accumulated:number
  admissions:Record<string,number>
  devices:Record<string,Device>
  rhythm:string|null
}
export interface RecordRow {
  revision:number
  entry:Entry
  engine?:AuthoritativeSimulationEvent
  capture?:CanonicalDeviceEvent
}
export function summary(run:Exercise):Summary{
  const {core,scenario,updatedAt}=run
  return {sessionId:core.sessionId,caseId:scenario.id,title:scenario.title,hlrMode:core.hlrMode,status:core.lifecycle,updatedAt}
}
export function elapsed(run:Exercise,now:number){
  return run.accumulated+(run.runningSince===null?0:Math.max(0,now-run.runningSince))
}
export function prepare(sessionId:string,uid:string,organisationId:string,trainingSessionId:string,setup:Setup,now:number):Exercise{
  const scenario=configure(setup)
  return {
    core:{
      schemaVersion:1,fictional:true,sessionId,fictionalPatientId:'fictional-'+randomUUID(),organisationId,
      leadInstructorUid:uid,lifecycle:'PREPARING',hlrMode:setup.hlrMode,focus:'ALL',
      capacity:{assistantInstructors:2,learnerUnits:6,monitorDevices:3},
      members:{[uid]:{uid,role:'INSTRUCTOR_LEAD',active:true,joinedAtEpochMs:now}}
    },
    trainingSessionId,scenario,setup,state:createSimulationState(scenario),revision:0,createdAt:now,updatedAt:now,
    runningSince:null,accumulated:0,admissions:{},devices:{},rhythm:setup.rhythm??null
  }
}
const transitions:Record<string,[Status[],Status,string]>={
  ready:[['PREPARING'],'OPEN','Klar til start'],
  start:[['OPEN'],'ACTIVE','Øvelse startet'],
  pause:[['ACTIVE'],'PAUSED','Øvelse sat på pause'],
  resume:[['PAUSED'],'ACTIVE','Øvelse genoptaget'],
  finish:[['ACTIVE','PAUSED'],'FINISHED','Øvelse afsluttet'],
  archive:[['FINISHED'],'ARCHIVED','Øvelse arkiveret']
}

// Every engine event is constructed from a validated registration, never a client-authored envelope.
function evolve(run:Exercise,row:RecordRow,actionId:string){
  const {entry:e,capture}=row
  const {core,scenario}=run
  const engine=new AuthoritativeSimulationCore(core,scenario,core.hlrMode,run.state)
  const event:AuthoritativeSimulationEvent={
    schemaVersion:1,fictional:true,sessionId:core.sessionId,fictionalPatientId:core.fictionalPatientId,
    eventId:e.eventId,idempotencyKey:e.eventId,correlationId:e.eventId,actorId:e.uid,actorRole:e.role,
    createdAtEpochMs:e.createdAt,
    eventType:capture?(capture.observationKind==='DEVICE_ACTION'?'MONITOR_ACTION':'MONITOR_OBSERVATION'):
      e.role==='LEARNER_UNIT'?'LEARNER_ACTION':'SIMULATION_COMMAND',
    payload:{
      command:{commandId:e.eventId,actionId,occurredAtMs:e.elapsedMs,description:e.label,
        type:capture?'DEFIBRILLATOR':actionId.startsWith('MED_')?'MEDICATION':actionId.startsWith('CPR_')?'CPR':'ACTION'},
      ...(capture&&{monitorType:capture.eventType,charged:capture.eventType==='DEFIB_SHOCK'})
    }
  }
  check(engine.ingest(event,e.createdAt).status==='ACCEPTED',409)
  const result=engine.current()
  const before=run.state.patient.id
  run.state=result.snapshot.simulationState
  e.actionId=actionId
  row.engine=event
  if(before!==run.state.patient.id){
    e.stateChange=before+' → '+run.state.patient.id
    if(result.transitionFeedback.length)e.feedback=result.transitionFeedback[0]
  }
}

export function operate(run:Exercise,row:RecordRow,c:Command){
  const {entry:e}=row
  const {core,scenario,state}=run
  const lead=e.role==='INSTRUCTOR_LEAD',staff=lead||e.role==='INSTRUCTOR_ASSISTANT'
  const active=core.lifecycle==='ACTIVE'
  check(core.lifecycle!=='ARCHIVED',409)
  if(Object.hasOwn(transitions,c.type)){
    const [from,to,label]=transitions[c.type]
    check(lead,403)
    check(from.includes(core.lifecycle),409)
    run.core=moveSessionLifecycle(core,e.uid,to)
    run.accumulated=e.elapsedMs
    run.runningSince=to==='ACTIVE'?e.createdAt:null
    if(to!=='ACTIVE')for(const [uid,d] of Object.entries(run.devices))run.devices[uid]=invalidateDevice(d)
    e.label=label
    return
  }
  if(c.type==='revoke'){
    check(lead,403)
    check(typeof c.uid==='string' && Object.hasOwn(core.members,c.uid)&&core.members[c.uid].active&&c.uid!==e.uid)
    run.core=revokeSessionMember(core,e.uid,c.uid,e.createdAt)
    delete run.devices[c.uid]
    e.label='Adgang fjernet · '+c.uid.slice(-6)
    return
  }
  if(c.type==='assess'){
    check(staff,403)
    check(active||core.lifecycle==='PAUSED'||core.lifecycle==='FINISHED',409)
    check(['observed','discuss'].includes(c.assessment)&&scenario.expectedActions.some(a=>a.actionId===c.actionId))
    e.actionId=c.actionId
    e.assessment=c.assessment
    e.label=(c.assessment==='observed'?'Observeret · ':'Drøft · ')+(actionById.get(c.actionId)?.label??c.actionId)
    e.correctable=true
    return
  }
  check(active,409)
  switch(c.type){
    case 'adjust':{
      check(lead,403)
      validateAdjustment(c.vitals,c.rhythm)
      check(c.rhythm!==undefined||Object.keys(c.vitals??{}).length)
      if(c.rhythm!==undefined)run.rhythm=c.rhythm
      run.state={...state,patient:{...state.patient,vitals:{...state.patient.vitals,...c.vitals}}}
      e.label='Observationer justeret'+(c.rhythm!==undefined?' · '+(c.rhythm??'Intet signal'):'')
      if(c.vitals)e.values=c.vitals
      break
    }
    case 'progress':{
      check(lead,403)
      const target=scenario.states.find(s=>s.id===c.stateId)
      check(target&&target.id!==state.patient.id)
      e.label='Instruktør ændrede forløbet'
      e.stateChange=state.patient.id+' → '+target.id
      run.state={...state,patient:target}
      break
    }
    case 'action':{
      check(staff||e.role==='LEARNER_UNIT',403)
      const action=actionById.get(c.actionId)
      check(action)
      check(!(action.alsOnly&&core.hlrMode==='BLS'&&scenario.category==='HLR'),403)
      e.label=action.label
      e.correctable=staff
      evolve(run,row,c.actionId)
      break
    }
    case 'device':{
      check(e.role==='MONITOR_DEVICE',403)
      let result:ReturnType<typeof applyDevice>
      try{
        result=applyDevice(run.devices[e.uid],c.command,{
          sessionId:core.sessionId,patientId:core.fictionalPatientId,deviceId:e.uid,eventId:e.eventId,
          now:e.createdAt,vitals:state.patient.vitals,rhythm:run.rhythm
        })
      }catch{throw new Denial(409,'Monitoren har ændret tilstand. Kontrollér den seneste visning.')}
      run.devices[e.uid]=result.device
      e.label=result.label
      if(result.type&&result.payload){
        row.capture=buildCanonicalDeviceEvent({eventId:e.eventId,sessionId:core.sessionId,type:result.type,
          payload:result.payload,measuredAtEpochMs:e.createdAt,generatedAtEpochMs:e.createdAt,sourceDeviceId:e.uid})
        if(result.payload.trace)e.trace=result.payload.trace as Entry['trace']
        if(row.capture.observationKind==='VITAL_SET'){
          e.values=Object.fromEntries(Object.entries(result.payload).filter(([,v])=>typeof v==='number'))
        }
        evolve(run,row,mapDefibEventToActionId(result.type))
      }
      break
    }
    default:throw new Denial()
  }
}
