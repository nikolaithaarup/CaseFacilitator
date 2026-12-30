import { admin, decodeSession } from './_lib/bridge.mjs'
import { endpoint } from './_lib/workflow.mjs'
export default function handler(req,res) {
  return endpoint(req,res,{admin,decodeSession})
}
