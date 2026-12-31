import type { Firestore, Transaction } from 'firebase-admin/firestore'
import { flushRelay, readRelay, relayStatus, stageRelay, type RelayTransport } from './relay'
import type { CanonicalDeviceEvent } from '../src/integrations/deviceEvents'
import type { ExerciseScope } from './relayProjection'

export interface Batch {
  read<T>(path:string):Promise<T|undefined>
  list<T>(path:string,order:string):Promise<T[]>
  put(path:string,data:object):void
  stage?(id:string,scope:ExerciseScope,capture:CanonicalDeviceEvent,revision:number):Promise<void>
}
export interface Storage {
  run<T>(work:(batch:Batch)=>Promise<T>):Promise<T>
  deliver?(id:string):ReturnType<typeof relayStatus>
}

export function firestoreStore(db:Firestore,transport?:RelayTransport):Storage {
  function batch(tx:Transaction):Batch {
    return {
      async read<T>(path:string){return (await tx.get(db.doc(path))).data() as T|undefined},
      async list<T>(path:string,order:string){
        const result=await tx.get(db.collection(path).orderBy(order))
        return result.docs.map(doc=>doc.data() as T)
      },
      put(path,data){tx.set(db.doc(path),data)},
      ...(transport&&{async stage(id:string,scope:ExerciseScope,capture:CanonicalDeviceEvent,revision:number){
        const root=db.doc('simulationSessions/'+id)
        stageRelay(tx,root,await readRelay(tx,root,scope),capture,revision)
      }})
    }
  }
  return {
    run: work=>db.runTransaction(tx=>work(batch(tx))),
    ...(transport&&{async deliver(id:string){
      const root=db.doc('simulationSessions/'+id)
      await flushRelay(db,root,transport)
      return relayStatus(root)
    }})
  }
}
