import { useLocalSearchParams } from 'expo-router'
import { usePortalSession, useStaffAccess } from './_layout'
import { Workflow } from '../src/workflow/Workflow.web'
import { PortalRequiredScreen } from '../src/screens/PortalRequiredScreen'

export default function Join(){
  const {sessionId,role}=useLocalSearchParams<{sessionId:string,role:string}>()
  const session=usePortalSession()
  const access=useStaffAccess()
  const assistant=role==='assistant'
  if(typeof sessionId!=='string'||!/^[a-zA-Z0-9_-]{16,96}$/.test(sessionId)||
     (!assistant&&role!=='defib'&&role!=='learner')||
     (assistant&&access!=='AUTHORISED_STAFF'&&!process.env.EXPO_PUBLIC_CF_REHEARSAL))
    return <PortalRequiredScreen/>
  return <Workflow key={sessionId+role+(session?.firebaseUid??'')} join={sessionId} guest={!assistant} staffId={assistant?session?.firebaseUid:undefined}/>
}
