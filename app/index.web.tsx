import { usePathname } from 'expo-router'
import { usePortalSession, useStaffAccess } from './_layout'
import { Workflow } from '../src/workflow/Workflow.web'
import { PortalRequiredScreen } from '../src/screens/PortalRequiredScreen'

export default function Index(){
  const session=usePortalSession()
  const access=useStaffAccess()
  if(usePathname()!=='/')return null
  if(access!=='AUTHORISED_STAFF'&&!process.env.EXPO_PUBLIC_CF_REHEARSAL)return <PortalRequiredScreen/>
  return <Workflow key={session?.firebaseUid} staffId={session?.firebaseUid}/>
}
