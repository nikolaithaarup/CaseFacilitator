import { createHash, randomBytes } from 'node:crypto'
import type {IncomingMessage,ServerResponse} from 'node:http'
import type {FacilitatorBridgeSession} from '../src/services/portalBridge'
import {gateway,guestIdentity,type Identity,type RequestBody,type Authorizer} from './gateway'
import {createAuthorizer} from './identity'
import {check,Denial} from './scenarios'
import {temporaryStore} from './rehearsal'
import {firestoreStore,type Storage} from './storage'
import type {Firestore} from 'firebase-admin/firestore'

interface Services {
  decodeSession:(req:IncomingMessage)=>{product:string,session:FacilitatorBridgeSession}|null
  admin:()=>{db:Firestore}
}

const review=process.env.VERCEL_ENV==='preview'&&process.env.VERCEL_GIT_COMMIT_REF==='review/cf-2027-simulation-workflow'
const ephemeral=review?temporaryStore():undefined

export type Sandbox={store:Storage,afterJoin?:(id:string,uid:string,patientId:string)=>Promise<void>}

export async function endpoint(req:IncomingMessage & {body?:unknown},res:ServerResponse,services:Services,sandbox?:Sandbox){
  res.setHeader('Content-Type','application/json; charset=utf-8')
  res.setHeader('Cache-Control','private, no-store')
  try{
    check(req.method==='POST'&&req.headers['x-cf-app']==='simulation-v1'&&
      req.headers['content-type']?.split(';')[0]==='application/json'&&
      (!req.headers.origin||new URL(req.headers.origin).host===req.headers.host),403)
    let raw=req.body
    if(!raw){
      let stream=''
      for await(const chunk of req){stream+=chunk;check(stream.length<=8192,413)}
      raw=stream
    }
    check((typeof raw==='string'?raw:JSON.stringify(raw)).length<=8192,413)
    const body:RequestBody=typeof raw==='string'?JSON.parse(raw):raw
    check(body&&typeof body==='object'&&!Array.isArray(body))
    const proof=req.headers['x-cf-device']
    let identity:Identity
    let store:Storage
    let authorize:Authorizer
    const guest=typeof proof==='string'?guestIdentity(proof,body.sessionId):null
    if(ephemeral||sandbox){
      // A separate fictional tenant for each review browser. The guest capability never grants staff access.
      store=sandbox?.store??ephemeral!
      const existing=req.headers.cookie?.match(/(?:^|; *)cf_rehearsal=([a-f0-9]{64})(?:;|$)/)?.[1]
      const key=existing??randomBytes(32).toString('hex')
      if(!guest&&!existing)res.setHeader('Set-Cookie','cf_rehearsal='+key+'; Path=/; HttpOnly; SameSite=Strict'+(ephemeral?'; Secure':''))
      identity=guest??{uid:'test_'+createHash('sha256').update(key).digest('hex').slice(0,40),staff:{organisationId:'demo-org',trainingSessionId:'demo-training'}}
      authorize=async()=>{}
    }else{
      // No automatic migration or fallback to legacy sessions, including in misconfigured previews.
      check(process.env.VERCEL_ENV!=='preview'&&process.env.CF_CANONICAL_ENABLED==='true',503,'Simulationsserveren er ikke aktiveret.')
      const stored=guest?null:services.decodeSession(req)
      const session=stored?.product==='FACILITATOR'?stored.session:undefined
      check(guest||session,401)
      identity=guest??{uid:session!.firebaseUid,staff:{organisationId:session!.descriptor.entitlement.organisationId,trainingSessionId:session!.facilitatorSessionId}}
      authorize=createAuthorizer(identity,session)
      store=firestoreStore(services.admin().db)
    }
    const result=await gateway(store,identity,body,authorize)
    if(sandbox?.afterJoin&&body.command?.type==='join'&&result.role==='MONITOR_DEVICE'&&result.session){
      await sandbox.afterJoin(result.session.sessionId,result.uid,result.session.patientId)
    }
    res.end(JSON.stringify({...result,rehearsal:!!ephemeral}))
  }catch(error){
    const denial=error instanceof Denial?error:null
    res.statusCode=denial?.status??(error instanceof SyntaxError?400:503)
    res.end(JSON.stringify({message:denial?.message??'Serveren kunne ikke bekræfte ændringen.'}))
  }
}
