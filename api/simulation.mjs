import { admin, decodeSession } from './_lib/bridge.mjs'
import { endpoint, authenticatedTransport } from './_lib/workflow.mjs'
import { reviewTransport } from './_lib/rehearsal.mjs'
export default function handler(req,res) {
  return endpoint(req,res,{admin,decodeSession,transport:reviewTransport(authenticatedTransport)})
}
