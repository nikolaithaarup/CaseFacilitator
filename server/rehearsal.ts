import type { Batch, Storage } from './storage'

// Process-local, synthetic preview only. Never a fallback for Firestore errors.
export function temporaryStore():Storage{
  const documents=new Map<string,object>()
  let queue=Promise.resolve()
  return {run<T>(work:(tx:Batch)=>Promise<T>){
    const result=queue.then(async()=>{
      const changes=new Map<string,object>()
      const value=await work({
        async read<V>(path:string){return structuredClone(documents.get(path)) as V|undefined},
        async list<V>(path:string,key:string){
          return Array.from(documents)
            .filter(([k])=>k.startsWith(path+'/')&&!k.slice(path.length+1).includes('/'))
            .map(([,v])=>structuredClone(v) as Record<string,number>)
            .sort((a,b)=>a[key]-b[key]) as V[]
        },
        put(path,data){changes.set(path,structuredClone(data))}
      })
      if(documents.size+changes.size>12000)throw new Error('Review store full')
      changes.forEach((value,key)=>documents.set(key,value))
      return value
    })
    queue=result.then(()=>{},()=>{})
    return result
  }}
}
