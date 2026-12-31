import { Pool } from "pg";
import type { Exercise } from "./exercise";
import type { Batch, Storage } from "./storage";
import {
  type Pending, type RelayTransport, claimUpdate, deliver, relayDocuments, sameScope, stillBound,
} from "./relay";
import { type RelayLink, validLink, identifier } from "./relayProjection";
import { check } from "./scenarios";

export const reviewScope = { organisationId: "SIM-academy", trainingSessionId: "SIM-training" };
export function isReview() {
  return process.env.VERCEL_ENV === "preview"
    && process.env.VERCEL_GIT_COMMIT_REF === "review/cf-2027-simulation-workflow";
}

// Only connections are cached. No exercise, credential or receipt is process-local.
let pool: Pool | undefined;
function database() {
  const url = new URL(process.env.CF_REHEARSAL_DATABASE_URL || "");
  const local = !process.env.VERCEL && !process.env.VERCEL_ENV
    && process.env.CF_REHEARSAL_TEST === "true" && url.hostname === "127.0.0.1";
  check((local || (isReview() && url.hostname.endsWith(".neon.tech")))
    && ["postgres:", "postgresql:"].includes(url.protocol) && url.pathname === "/cf_rehearsal"
    && url.username && url.password, 503);
  // Construct the config explicitly. URL query options cannot disable certificate checks or change hosts.
  if (!pool) {
    pool = new Pool({
      host: url.hostname, port: Number(url.port || 5432), database: "cf_rehearsal",
      user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
      ssl: local ? false : { rejectUnauthorized: true },
      max: 4, connectionTimeoutMillis: 6_000, idleTimeoutMillis: 10_000, allowExitOnIdle: true,
    });
    pool.on("error", () => console.error("Synthetic database connection closed"));
  }
  return pool;
}

function root(id: string) {
  check(identifier(id));
  return "simulationSessions/" + id;
}
const grant = (id: string) => root(id) + "/ppj/link";
const truth = (id: string) => root(id) + "/instructorTruth/current";
const outbox = (id: string) => root(id) + "/ppjOutbox";

// The first read identifies the exercise. Lock before the read, including for a
// new exercise with no rows yet. History is an atomic per-exercise projection.
async function run<T>(work: (batch: Batch) => Promise<T>): Promise<T> {
  const client = await database().connect();
  let destroy = false;
  try {
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED; SET LOCAL lock_timeout = '4s'");
    let lock: Promise<unknown> | undefined;
    function acquire(path: string) {
      const exercise = path.split("/").slice(0, 2).join("/");
      return lock ??= client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [exercise]);
    }
    const writes = new Map<string, object>();
    const batch: Batch = {
      async read<V>(path: string) {
        await acquire(path);
        const { rows } = await client.query("SELECT body FROM public.cf_rehearsal_documents WHERE path=$1", [path]);
        return rows[0]?.body as V | undefined;
      },
      async list<V>(path: string, key: string) {
        await acquire(path);
        const { rows } = await client.query(
          "SELECT body FROM public.cf_rehearsal_documents WHERE parent=$1 ORDER BY body -> $2::text, path", [path, key],
        );
        return rows.map(({ body }) => body as V);
      },
      put(path, data) { writes.set(path, data); },
      async stage(id, scope, capture, revision) {
        const link = await batch.read<RelayLink>(grant(id));
        if (!validLink(link, id, Date.now()) || !sameScope(scope, link)) return;
        for (const { id: key, body } of relayDocuments(id, link, capture, revision)) {
          batch.put(outbox(id) + "/" + key, body);
        }
      },
    };
    const result = await work(batch);
    if (writes.size) {
      check(lock, 503);
      await client.query(
        `INSERT INTO public.cf_rehearsal_documents(path,body) SELECT key,value FROM jsonb_each($1::jsonb)
         ON CONFLICT(path) DO UPDATE SET body=EXCLUDED.body`, [JSON.stringify(Object.fromEntries(writes))],
      );
    }
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { destroy = true; }
    throw error;
  } finally { client.release(destroy); }
}

async function current(tx: Batch, id: string) {
  const exercise = await tx.read<Exercise>(truth(id));
  check(exercise?.core.fictional && exercise.core.sessionId === id
    && exercise.core.organisationId === reviewScope.organisationId
    && exercise.trainingSessionId === reviewScope.trainingSessionId, 404);
  const link = await tx.read<RelayLink>(grant(id));
  return { run: exercise, link: link ?? null };
}

// Server-side provisioning only. No submitted gateway command has this authority.
export function readReview(id: string) { return run(tx => current(tx, id)); }

export type ReviewBinding = Pick<RelayLink, "exerciseId" | "sourceDeviceId" | "sessionExternalId"
  | "incidentExternalId" | "unitExternalId" | "patientExternalId" | "assignmentVersion" | "expiresAt">
  & { validFrom?: number; expectedLeadUid?: string };

export function bindReview(input: ReviewBinding) {
  return run(async tx => {
    const { exerciseId, sourceDeviceId, sessionExternalId, incidentExternalId, unitExternalId,
      patientExternalId, assignmentVersion, expiresAt, expectedLeadUid } = input;
    const { run: exercise, link: prior } = await current(tx, exerciseId);
    check(!expectedLeadUid || exercise.core.leadInstructorUid === expectedLeadUid, 403);
    const now = Date.now();
    const link: RelayLink = {
      ...reviewScope, schemaVersion: "1.0", fictional: true, active: true,
      exerciseId, sourceDeviceId, sessionExternalId, incidentExternalId, unitExternalId,
      patientExternalId, assignmentVersion, expiresAt, validFrom: input.validFrom ?? now,
      fictionalPatientId: exercise.core.fictionalPatientId,
    };
    check(validLink(link, exerciseId, now) && stillBound(exercise, link), 403);
    if (prior && prior.assignmentVersion === assignmentVersion) {
      check(validLink(prior, exerciseId, now) && prior.sourceDeviceId === sourceDeviceId
        && prior.sessionExternalId === sessionExternalId && prior.incidentExternalId === incidentExternalId
        && prior.unitExternalId === unitExternalId && prior.patientExternalId === patientExternalId, 409);
      return prior; // an exact retry cannot extend or restore a grant
    }
    check(!prior || assignmentVersion > prior.assignmentVersion, 409);
    tx.put(grant(exerciseId), link);
    return link;
  });
}

export function revokeReview(id: string, version: number) {
  return run(async tx => {
    const { link } = await current(tx, id);
    check(link && link.assignmentVersion === version, 409);
    tx.put(grant(id), { ...link, active: false });
  });
}

type Job = Omit<Pending, "status"> & {
  status: "RECEIVED" | "PENDING" | "FAILED"; receipt?: { status: string };
};

async function status(id: string) {
  return run(async tx => {
    const { run: exercise, link } = await current(tx, id);
    const connected = validLink(link, id, Date.now()) && stillBound(exercise, link);
    const jobs = await tx.list<Job>(outbox(id), "nextAt");
    return {
      connected, pending: jobs.filter(j => j.status === "PENDING").length,
      received: jobs.filter(j => j.status === "RECEIVED").length,
      failed: jobs.filter(j => j.status === "FAILED").length,
      duplicates: jobs.filter(j => j.status === "RECEIVED" && j.receipt?.status === "DUPLICATE").length,
    };
  });
}
export async function inspectReview(id: string) {
  const { received, failed, pending, duplicates } = await status(id);
  return { received, failed, pending, duplicates };
}

async function flush(id: string, transport: RelayTransport) {
  const leases = await run(async tx => {
    const { run: exercise, link } = await current(tx, id);
    const jobs = (await tx.list<Pending>(outbox(id), "nextAt"))
      .filter(j => j.status === "PENDING" && j.nextAt <= Date.now()).slice(0, 8);
    return jobs.flatMap(job => {
      const eventId = job.observation.eventId;
      const update = claimUpdate(id, eventId, job, link, exercise);
      if (!update) return [];
      const path = outbox(id) + "/" + eventId;
      tx.put(path, { ...job, ...update });
      return "attempt" in update ? [{ path, observation: job.observation, attempt: update.attempt }] : [];
    });
  });
  // Network I/O is outside the database transaction. A lost acknowledgement leaves
  // a durable lease and an immutable event ID for the next authorised poll.
  await Promise.all(leases.map(async ({ path, observation, attempt }) => {
    const result = await deliver(observation, transport, attempt);
    await run(async tx => {
      const job = await tx.read<Job>(path);
      if (job?.status === "PENDING" && job.attempt === attempt) tx.put(path, { ...job, ...result });
    });
  }));
}

export function reviewStore(transport?: RelayTransport): Storage {
  return {
    run,
    async deliver(id) {
      if (transport) await flush(id, transport);
      const { connected, received, failed, pending } = await status(id);
      return { connected, received, failed, pending };
    },
  };
}
