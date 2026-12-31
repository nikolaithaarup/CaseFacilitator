import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";

export function pairedPreview(env = process.env) {
  return env.VERCEL_ENV === "preview" &&
    env.VERCEL_GIT_COMMIT_REF === "review/cf-2027-simulation-workflow";
}

// No arbitrary destination, production endpoint, or browser-provided URL.
export function reviewTransport(factory, env = process.env) {
  if (!pairedPreview(env)) return;
  const url = env.CF_REHEARSAL_RECEIVER;
  const token = env.CF_REHEARSAL_RELAY_TOKEN;
  if (!/^https:\/\/sb-[a-z0-9-]+\.vercel\.run\/api\/observations$/.test(url ?? "")
    || !/^[0-9a-f]{64}$/.test(token ?? "")) return;
  return factory(url, token);
}

export function canProvision(req, env = process.env) {
  const credential = env.CF_REHEARSAL_CONTROL;
  if (!pairedPreview(env) || !/^[0-9a-f]{64}$/.test(credential ?? "") ||
      req.method !== "POST" || req.headers.origin || req.headers["sec-fetch-site"] ||
      req.headers["content-type"] !== "application/json") return false;
  const want = Buffer.from("Bearer " + credential);
  const supplied = Buffer.from(req.headers.authorization ?? "");
  return supplied.length === want.length && timingSafeEqual(want, supplied);
}

// Server-to-server only. Provisioning is limited to the fictional A1 rehearsal,
// a short lease, an existing active monitor and the exercise owner's identity.
export async function provision({ action, scope }, storage, now = Date.now()) {
  if (!scope || !/^[a-zA-Z0-9_-]{16,96}$/.test(scope.exerciseId ?? "") ||
      !/^test_[a-f0-9]{40}$/.test(scope.expectedLeadUid ?? "") ||
      !/^guest_[a-f0-9]{40}$/.test(scope.sourceDeviceId ?? "") ||
      scope.sessionExternalId !== "ses_example" || scope.unitExternalId !== "A1" ||
      !Number.isSafeInteger(scope.assignmentVersion) || scope.assignmentVersion < 1)
    throw Error("Scope required");
  const { exerciseId: id } = scope;
  if (action === "bind") {
    if (!scope.patientExternalId || !Number.isSafeInteger(scope.validFrom) ||
        scope.validFrom < now - 900000 || scope.expiresAt > now + 660000)
      throw Error("Invalid lease");
    await storage.bindReview(scope);
    return { bound: true };
  }
  const { run, link } = await storage.readReview(id);
  if (run.core.leadInstructorUid !== scope.expectedLeadUid ||
      link?.sourceDeviceId !== scope.sourceDeviceId || link?.assignmentVersion !== scope.assignmentVersion ||
      link.sessionExternalId !== scope.sessionExternalId || link.patientExternalId !== scope.patientExternalId ||
      link.incidentExternalId !== scope.incidentExternalId || link.unitExternalId !== scope.unitExternalId)
    throw Error("Stale rehearsal");
  if (action === "inspect") return storage.inspectReview(id);
  if (action !== "revoke") throw Error("Unknown request");
  await storage.revokeReview(id, scope.assignmentVersion);
  return { revoked: true };
}
