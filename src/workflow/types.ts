import type { CaseScenario, HlrLevel, PatientState, PatientVitals } from '../domain/cases/types'
import type { FacilitatorRole } from '../security/roles'
import type { SessionLifecycle } from '../application/session/lifecycle'
import type { DeviceCommand, MonitorView } from '../monitor/device'

export type Role = FacilitatorRole
export type Status = SessionLifecycle
export interface Entry {
  eventId: string
  elapsedMs: number
  createdAt: number
  revision: number
  role: Role
  uid: string
  label: string
  actionId?: string
  corrects?: string
  stateChange?: string
  feedback?: string
  correctable?: boolean
  assessment?: "observed"|"discuss"
  trace?: import('../monitor/rhythms').Trace
  values?: Partial<PatientVitals>
}
export interface Summary {
  sessionId:string
  title:string
  caseId:string
  status:Status
  updatedAt:number
  hlrMode:HlrLevel
}
export interface Setup {
  caseId:string
  hlrMode:HlrLevel
  vitals?:Partial<PatientVitals>
  age?:number
  sex?:'M'|'K'
  rhythm?:string|null
  transitionIds?:string[]
}
export type Command =
 | {type:'create', setup:Setup}
 | {type:'open',sessionId:string}
 | {type:'home'}
 | {type:'ready'|'start'|'pause'|'resume'|'finish'|'archive'}
 | {type:'invite',role:Exclude<Role,'INSTRUCTOR_LEAD'>}
 | {type:'revoke',uid:string}
 | {type:'action',actionId:string}
 | {type:'assess',actionId:string,assessment:'observed'|'discuss'}
 | {type:'correct',eventId:string}
 | {type:'progress',stateId:string}
 | {type:'adjust',vitals?:Partial<PatientVitals>,rhythm?:string|null}
 | {type:'device',command:DeviceCommand}
export interface Workspace {
  uid:string
  rehearsal?:boolean
  role:Role
  now:number
  catalogue:CaseScenario[]
  history:Summary[]
  session?:Summary & {
    patientId:string
    blsOnly?:boolean
    revision:number
    elapsedMs:number
    events:Entry[]
    scenario?:CaseScenario
    setup?:Setup
    patient?:PatientState
    rhythm?:string|null
    members:{uid:string,role:Role,online:boolean}[]
    monitor?:MonitorView
    relay:{connected:boolean,pending:number,failed:number,received:number}
  }
  invite?:{url:string,role:Role,expiresAt:number}
}

// Input bounds for fictional exercises, not clinical targets.
export const ranges: Record<keyof PatientVitals,[number,number]> = {
 hr:[0,350],rr:[0,150],btSys:[0,350],btDia:[0,250],spo2:[0,100],
 etco2:[0,25],temp:[0,50],bs:[0,100],gcs:[3,15],painNrs:[0,10]
}
