import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve,extname} from 'node:path'
import {initializeApp,deleteApp} from 'firebase-admin/app'
import {getFirestore} from 'firebase-admin/firestore'
import {endpoint} from '../server/endpoint'
import {reviewScope} from '../server/rehearsal'
import {firestoreStore} from '../server/storage'
import {testPpj} from './relay-harness'

export async function serve(connected:boolean){
  if(!/^(localhost|127\.0\.0\.1):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST??''))throw Error('Loopback emulator required')
  const app=initializeApp({projectId:'demo-synapse-facilitator'},'browser')
  const db=getFirestore(app)
  const ppj=testPpj()
  const store=firestoreStore(db,connected?ppj.transport:undefined)
  const never=():never=>{throw Error('Live connection forbidden')}
  const dir=resolve('dist')
  const mime:Record<string,string>={'.html':'text/html','.js':'text/javascript','.css':'text/css','.ttf':'font/ttf','.png':'image/png','.ico':'image/x-icon'}
  const server=createServer(async(req,res)=>{
    const path=new URL(req.url!,'http://localhost').pathname
    if(path==='/api/simulation'){
      await endpoint(req,res,{admin:never,decodeSession:never},{store,afterJoin:async(id,uid,patientId)=>{
        if(connected)await ppj.bind(db.doc('simulationSessions/'+id),{...reviewScope,
          sourceDeviceId:uid,fictionalPatientId:patientId})
      }})
      return
    }
    const filename=resolve(dir,'.'+(path==='/'?'/index.html':path==='/join'?'/join.html':path))
    try{
      if(!filename.startsWith(dir+'/')||!mime[extname(filename)])throw Error()
      const content=await readFile(filename)
      res.setHeader('Content-Type',mime[extname(filename)])
      res.end(content)
    }catch{res.writeHead(404);res.end()}
  })
  await new Promise<void>(ok=>server.listen(0,'127.0.0.1',ok))
  const address=server.address()
  if(!address||typeof address==='string')throw Error('No listener')
  return {url:'http://127.0.0.1:'+address.port,ppj,async stop(){server.close();server.closeAllConnections();await deleteApp(app)}}
}
