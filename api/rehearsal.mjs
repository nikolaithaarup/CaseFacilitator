import { Buffer } from "node:buffer";
import * as storage from "./_lib/workflow.mjs";
import { canProvision, provision } from "./_lib/rehearsal.mjs";
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  if (!canProvision(req)) return res.writeHead(404).end();
  try {
    let body = req.body;
    if (body === undefined) {
      body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4096) return res.writeHead(413).end();
      }
    }
    if (Buffer.byteLength(JSON.stringify(body)) > 4096) return res.writeHead(413).end();
    const result = await provision(typeof body === "string" ? JSON.parse(body) : body, storage);
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(result));
  } catch {
    res.writeHead(409).end();
  }
}
