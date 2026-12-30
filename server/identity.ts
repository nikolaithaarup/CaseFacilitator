import type { FacilitatorBridgeSession } from '../src/services/portalBridge'
import type { Authorizer, Identity } from './gateway'
import { check } from './scenarios'

interface Grant {
  active:boolean
  capability:string
  subjectType:string
  subjectId:string
  organisationId:string
  trainingSessionId:string
  facilitatorSessionId:string
  revocationVersion:number
  accessBinding:string
  authorisedRole:string
  leaseExpiresAt:{toMillis():number}
}
export function createAuthorizer(identity:Identity,session?:FacilitatorBridgeSession):Authorizer{
  return async(tx,run)=>{
    const {staff,uid}=identity
    const lead=run?.core.leadInstructorUid
    check(staff||lead,401)
    const verify=async(userId:string)=>{
      const grant=await tx.read<Grant>('facilitatorAccessGrants/'+userId)
      check(grant?.active===true&&Number.isSafeInteger(grant.revocationVersion)&&grant.capability==='INSTRUCTOR'&&['INSTRUCTOR_LEAD','INSTRUCTOR_ASSISTANT'].includes(grant.authorisedRole)&&grant.subjectType==='STAFF'&&
        grant.leaseExpiresAt?.toMillis()>Date.now()&&grant.trainingSessionId===grant.facilitatorSessionId&&
        grant.trainingSessionId===(run?.trainingSessionId??staff?.trainingSessionId)&&
        grant.organisationId===(run?.core.organisationId??staff?.organisationId),403)
      return grant
    }
    if(staff){
      check(session?.status==='ACTIVE'&&session.firebaseUid===uid&&session.descriptor.entitlement.subjectType==='STAFF'&&
        Date.parse(session.leaseExpiresAt)>Date.now()&&session.facilitatorSessionId===staff.trainingSessionId&&
        session.descriptor.entitlement.organisationId===staff.organisationId,401)
      const grant=await verify(uid)
      check(grant.subjectId===session.descriptor.entitlement.subjectId&&grant.accessBinding===session.accessBinding&&
        grant.revocationVersion===session.revocationVersion,403)
      if(!lead||lead===uid){
        check(grant.authorisedRole==='INSTRUCTOR_LEAD',403)
        return grant.revocationVersion
      }
    }
    // A monitor's invitation must not outlive the instructor's grant.
    check(lead&&lead!==uid,403)
    const owner=await verify(lead)
    check(owner.authorisedRole==='INSTRUCTOR_LEAD',403)
    return owner.revocationVersion
  }
}
