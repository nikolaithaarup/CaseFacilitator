import type { DocumentReference, Firestore, Transaction } from "firebase-admin/firestore";
import type { CanonicalDeviceEvent } from "../src/integrations/deviceEvents";
import type { Exercise } from "./exercise";
import {
  type ExerciseScope, type Observation, type RelayLink,
  matchesAssignment, projectCapture, validLink,
} from "./relayProjection";

export interface Receipt {
  schemaVersion: "1.0";
  correlationId: string;
  status: "ACCEPTED" | "DUPLICATE" | "REJECTED" | "CONFLICT";
}

export type RelayTransport = (event: Observation, signal: AbortSignal) => Promise<Receipt>;

const grant = (root: DocumentReference) => root.collection("ppj").doc("link");
const truth = (root: DocumentReference) => root.collection("instructorTruth").doc("current");
const outbox = (root: DocumentReference) => root.collection("ppjOutbox");
const stop = Number.MAX_SAFE_INTEGER;
const attempts = 4;
const timeoutMs = 3_000;
class PermanentTransportError extends Error {}

export function sameScope(scope: ExerciseScope, link: RelayLink) {
  return scope.organisationId === link.organisationId
    && scope.trainingSessionId === link.trainingSessionId
    && scope.fictionalPatientId === link.fictionalPatientId;
}

export function stillBound(run: Exercise | undefined, link: RelayLink) {
  const core = run?.core;
  const source = core?.members[link.sourceDeviceId];
  return core?.fictional === true && core.sessionId === link.exerciseId
    && ["PREPARING", "OPEN", "ACTIVE", "PAUSED"].includes(core.lifecycle)
    && core.organisationId === link.organisationId && core.fictionalPatientId === link.fictionalPatientId
    && run?.trainingSessionId === link.trainingSessionId && source?.active === true
    && source.uid === link.sourceDeviceId && source.role === "MONITOR_DEVICE";
}

/** Must run in the CF transaction before writing. There is no client mapping API. */
export async function readRelay(tx: Transaction, root: DocumentReference, scope: ExerciseScope) {
  const link = (await tx.get(grant(root))).data();
  return validLink(link, root.id, Date.now()) && sameScope(scope, link) ? link : null;
}

function failed(reason: string) {
  return { status: "FAILED", reason, nextAt: stop, finishedAt: Date.now() };
}

/** The gateway already deduplicates the complete capture in this transaction. */
export function stageRelay(
  tx: Transaction, root: DocumentReference, link: RelayLink | null,
  capture: CanonicalDeviceEvent, revision: number,
) {
  for (const { id, body } of relayDocuments(root.id, link, capture, revision)) {
    tx.create(outbox(root).doc(id), body);
  }
}

export function relayDocuments(
  exerciseId: string, link: RelayLink | null, capture: CanonicalDeviceEvent, revision: number,
) {
  if (!link || link.sourceDeviceId !== capture.sourceDeviceId || link.exerciseId !== exerciseId) return [];
  let observations: Observation[];
  try {
    observations = projectCapture(link, capture, revision);
  } catch {
    // Preserve the local acquisition even if it cannot be represented in PPJ.
    return [{ id: capture.eventId, body: { ...failed("INVALID_PROJECTION"), captureId: capture.eventId } }];
  }
  return observations.map(observation => ({
    id: observation.eventId, body: {
      observation,
      scope: {
        organisationId: link.organisationId,
        trainingSessionId: link.trainingSessionId,
        fictionalPatientId: link.fictionalPatientId,
      },
      status: "PENDING", attempt: 0, nextAt: 0,
    },
  }));
}

export interface Pending {
  observation: Observation;
  scope: ExerciseScope;
  status: "PENDING";
  attempt: number;
  nextAt: number;
}

/** Shared lease and grant rules for both transactional stores. */
export function claimUpdate(
  exerciseId: string, eventId: string, job: Pending | undefined, link: unknown, run: Exercise | undefined,
) {
  const now = Date.now();
  if (job?.status !== "PENDING" || job.nextAt > now) return null;
  if (!validLink(link, exerciseId, now) || !sameScope(job.scope, link) || !stillBound(run, link)
      || !matchesAssignment(link, job.observation) || job.observation.eventId !== eventId) {
    return failed("STALE_ASSIGNMENT");
  }
  if (job.attempt >= attempts) {
    return failed("DELIVERY_UNCONFIRMED");
  }
  const attempt = job.attempt + 1;
  return { attempt, nextAt: now + timeoutMs * 2 };
}

/** Claim against the CURRENT binding. I/O is outside the retryable Firestore transaction. */
async function claim(db: Firestore, root: DocumentReference, ref: DocumentReference) {
  return db.runTransaction(async tx => {
    const [snapshot, mapping, run] = await tx.getAll(ref, grant(root), truth(root));
    const job = snapshot.data() as Pending | undefined;
    const link = mapping.data();
    const update = claimUpdate(root.id, ref.id, job, link, run.data() as Exercise);
    if (!job || !update) return null;
    tx.update(ref, update);
    return "attempt" in update ? { observation: job.observation, attempt: update.attempt } : null;
  });
}

export async function deliver(event: Observation, transport: RelayTransport, attempt: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const receipt = await Promise.race([
      transport(event, controller.signal),
      new Promise<never>((_, reject) => controller.signal.addEventListener("abort", () => reject(new Error("TIMEOUT")), { once: true })),
    ]);
    if (receipt?.schemaVersion !== "1.0" || receipt.correlationId !== event.eventId
        || !["ACCEPTED", "DUPLICATE", "REJECTED", "CONFLICT"].includes(receipt.status)) {
      return failed("INVALID_RECEIPT");
    }
    const status = receipt.status;
    const result = status === "ACCEPTED" || status === "DUPLICATE"
      ? { status: "RECEIVED", nextAt: stop, finishedAt: Date.now() }
      : failed(status);
    return { ...result, receipt: { status, correlationId: event.eventId, schemaVersion: "1.0" } };
  } catch (error) {
    if (error instanceof PermanentTransportError) return failed(error.message);
    if (attempt >= attempts) return failed("DELIVERY_UNCONFIRMED");
    return { nextAt: Date.now() + 1_000 * 2 ** (attempt - 1) };
  } finally {
    clearTimeout(timer);
  }
}

/** Drain a bounded batch after commits and on authorised polls, including reloads. */
export async function flushRelay(db: Firestore, root: DocumentReference, transport: RelayTransport) {
  const due = await outbox(root).where("nextAt", "<=", Date.now()).limit(8).get();
  await Promise.all(due.docs.map(async ({ ref }) => {
    const job = await claim(db, root, ref);
    if (!job) return;
    const update = await deliver(job.observation, transport, job.attempt);
    await db.runTransaction(async tx => {
      const current = (await tx.get(ref)).data();
      if (current?.status === "PENDING" && current.attempt === job.attempt) tx.update(ref, update);
    });
  }));
}

export async function relayStatus(root: DocumentReference) {
  const count = async (status: string) => (await outbox(root).where("status", "==", status).count().get()).data().count;
  const [mapping, run, pending, failed, received] = await Promise.all([
    grant(root).get(), truth(root).get(), count("PENDING"), count("FAILED"), count("RECEIVED"),
  ]);
  const link = mapping.data();
  const connected = validLink(link, root.id, Date.now()) && stillBound(run.data() as Exercise, link);
  return { connected, pending, failed, received };
}

/** Server-only construction. No env auto-detection or implicit production endpoint. */
export function authenticatedTransport(endpoint: string, serviceToken: string): RelayTransport {
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash
      || serviceToken.trim().length < 32 || /\s/.test(serviceToken)) throw new Error("INVALID_RELAY_CONFIG");
  return async (observation, signal) => {
    const response = await fetch(url, {
      method: "POST", redirect: "error", cache: "no-store", signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceToken}` },
      body: JSON.stringify(observation),
    });
    if (response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)) {
      throw new PermanentTransportError(`HTTP_${response.status}`);
    }
    if (!response.ok) throw new Error("RELAY_UNAVAILABLE");
    return response.json();
  };
}
