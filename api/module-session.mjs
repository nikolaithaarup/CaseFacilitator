import {
  admin,
  clearSessionCookie,
  decodeSession,
  json,
  requireActiveFacilitatorGrant,
  setSessionCookie,
  Timestamp,
} from "./_lib/bridge.mjs";
import { applyFacilitatorRenewal, deactivateExactFacilitatorGrant, FacilitatorRenewalError, requestFacilitatorRenewal, shouldRenewFacilitator } from "./_lib/lease-renewal.mjs";

export default async function handler(req, res) {
  if (req.method === "DELETE") {
    clearSessionCookie(res);
    return json(res, 200, { ok: true });
  }
  if (req.method !== "GET" && req.method !== "POST") {
    return json(res, 405, { error: "METHOD_NOT_ALLOWED" });
  }
  const stored = decodeSession(req);
  if (!stored || stored.product !== "FACILITATOR") {
    clearSessionCookie(res);
    return json(res, 401, { error: "NO_SESSION" });
  }
  try {
    const { auth, db } = admin();
    let session = stored.session;
    const validation = await requireActiveFacilitatorGrant(db, session);
    if (!validation.ok) {
      clearSessionCookie(res);
      return json(res, validation.status, { error: validation.error });
    }
    if (process.env.FACILITATOR_LEASE_RENEWAL_ENABLED === "true" && shouldRenewFacilitator(session)) {
      const timestamp = (millis) => Timestamp.fromMillis(millis);
      try {
        const secret = process.env.FACILITATOR_MODULE_SERVICE_SECRET;
        const portal = process.env.SYNAPSE_PORTAL_INTERNAL_URL || process.env.SYNAPSE_PORTAL_URL || "https://portal.synapsestudio.dk";
        const response = await requestFacilitatorRenewal(session, { portal, secret });
        session = await applyFacilitatorRenewal({ db, session, response, secret, timestamp });
        // Refresh the existing signed cookie, not the identity or exercise.
        setSessionCookie(res, { product: "FACILITATOR", session });
      } catch (error) {
        if (error instanceof FacilitatorRenewalError && [401, 403].includes(error.status)) {
          await deactivateExactFacilitatorGrant({ db, session, timestamp }).catch(() => undefined);
          clearSessionCookie(res);
          return json(res, error.status, { error: "GRANT_REVOKED_OR_EXPIRED" });
        }
        // Retrying the same still-live lease is safe after an uncertain
        // response. Do not silently mint a longer local lease on outage.
        return json(res, 503, { error: "PORTAL_RENEWAL_UNAVAILABLE" });
      }
    }
    await db.doc(`facilitatorAccessGrants/${session.firebaseUid}`).update({
      lastValidatedAt: Timestamp.now(),
    });
    const token = await auth.createCustomToken(session.firebaseUid, {
      facilitatorConnected: true,
      facilitatorSessionId: session.facilitatorSessionId,
      facilitatorRole: validation.grant.authorisedRole,
      facilitatorRevocationVersion: session.revocationVersion,
      facilitatorAccessBinding: session.accessBinding,
    });
    return json(res, 200, { session, firebaseCustomToken: token });
  } catch {
    return json(res, 500, { error: "BRIDGE_ERROR" });
  }
}
