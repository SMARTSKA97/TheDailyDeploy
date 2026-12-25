import type { NeonDbClient } from '../traffic/db.ts';
import type { DestinationId } from './adapters.ts';
import type { MediaBinding, PublicationJobRecord, PublicationReceiptRecord } from './orchestrator.ts';

export type JobContentKind =
  | 'article'
  | 'journal'
  | 'tutorial'
  | 'story'
  | 'release-note'
  | 'showcase'
  | 'update'
  | 'social-post';

export interface CreateJobInput {
  id: string;
  idempotencyKey: string;
  notionPageId: string;
  contentKind: JobContentKind;
  destination: DestinationId;
  destinationAccountId?: string | null;
  contentRevision: number;
  approvedRevision: number | null;
  approvalHash: string;
  approvedBy: string | null;
  synthetic: boolean;
  dryRun: boolean;
  scheduledAtUtc: string;
  payload: PublicationJobRecord['payload'];
  mediaBindings: MediaBinding[];
  maxAttempts?: number;
  status?: 'draft' | 'approved' | 'scheduled';
}

function mapJobRow(r: Record<string, any>): PublicationJobRecord {
  const rawManifest = Array.isArray(r.media_manifest) ? r.media_manifest : [];
  const mediaBindings: MediaBinding[] = rawManifest
    .map((m: any) => {
      if (m && typeof m === 'object' && typeof m.id === 'string' && typeof m.sha256 === 'string') {
        return { id: m.id, sha256: m.sha256 };
      }
      return null;
    })
    .filter((m: MediaBinding | null): m is MediaBinding => m !== null);

  const mediaIds = rawManifest.map((m: any) => (m && typeof m === 'object' ? String(m.id ?? '') : String(m))).filter(Boolean);

  return {
    id: r.id,
    idempotencyKey: r.idempotency_key,
    notionPageId: r.notion_page_id,
    destination: r.destination as DestinationId,
    destinationAccountId: r.destination_account_id ?? null,
    contentRevision: Number(r.content_revision),
    approvedRevision: r.approved_revision != null ? Number(r.approved_revision) : null,
    approvalHash: r.approval_hash,
    approvedBy: r.approved_by ?? null,
    synthetic: Boolean(r.synthetic),
    dryRun: Boolean(r.dry_run),
    scheduledAtUtc: new Date(r.scheduled_at_utc).toISOString(),
    payload: r.payload_snapshot,
    mediaIds,
    mediaBindings: mediaBindings.length > 0 ? mediaBindings : undefined,
    status: r.status,
    attempts: Number(r.attempts),
    maxAttempts: Number(r.max_attempts),
    nextRetryAtUtc: r.next_retry_at ? new Date(r.next_retry_at).toISOString() : null,
    leaseOwner: r.lease_owner ?? null,
    leaseExpiresAtUtc: r.lease_expires_at ? new Date(r.lease_expires_at).toISOString() : null,
    lastError: r.last_error ?? null,
  };
}

/**
 * Neon Postgres repository for durable Studio publishing jobs, receipts, global pause,
 * and audit trail. Uses atomic `FOR UPDATE SKIP LOCKED` claiming and single-statement
 * CTE persistence so Neon HTTP requests remain transactionally consistent.
 */
export async function isGlobalPauseEnabled(db: NeonDbClient): Promise<boolean> {
  const res = await db.query<{ value: unknown }>(
    `SELECT value FROM dailydeploy.studio_settings WHERE key = 'global_pause'`
  );
  return res.rows[0]?.value === true || res.rows[0]?.value === 'true';
}

export async function setGlobalPause(
  db: NeonDbClient,
  paused: boolean,
  actor: string
): Promise<void> {
  await db.query(
    `WITH upserted AS (
       INSERT INTO dailydeploy.studio_settings (key, value, updated_by, updated_at)
       VALUES ('global_pause', $1::jsonb, $2, now())
       ON CONFLICT (key) DO UPDATE
         SET value = EXCLUDED.value,
             updated_by = EXCLUDED.updated_by,
             updated_at = now()
       RETURNING key
     )
     INSERT INTO dailydeploy.studio_audit_log (actor, action, target_type, target_id, details)
     SELECT $2, 'set_global_pause', 'setting', key, $3::jsonb FROM upserted`,
    [JSON.stringify(paused), actor, JSON.stringify({ paused })]
  );
}

/**
 * Persists a new publication job idempotently (by `idempotency_key`) together with an audit row
 * in a single atomic Postgres statement.
 */
export async function createPublicationJob(
  db: NeonDbClient,
  input: CreateJobInput,
  actor: string
): Promise<{ created: boolean; job: PublicationJobRecord | null }> {
  if (input.synthetic) {
    throw new Error('Refusing to enqueue synthetic record for publication');
  }
  const initialStatus = input.status ?? (input.approvedRevision === input.contentRevision && input.approvedBy ? 'scheduled' : 'draft');
  const mediaManifest = input.mediaBindings.map((m) => ({ id: m.id, sha256: m.sha256 }));

  const res = await db.query<Record<string, any>>(
    `WITH inserted AS (
       INSERT INTO dailydeploy.publication_jobs (
         id, idempotency_key, notion_page_id, content_kind, destination, destination_account_id,
         content_revision, approved_revision, approval_hash, approved_by, approved_at,
         synthetic, dry_run, scheduled_at_utc, payload_snapshot, media_manifest,
         status, max_attempts
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, $10, CASE WHEN $10 IS NOT NULL THEN now() ELSE NULL END,
         $11, $12, $13, $14::jsonb, $15::jsonb,
         $16, $17
       )
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING *
     ),
     audited AS (
       INSERT INTO dailydeploy.studio_audit_log (actor, action, target_type, target_id, details)
       SELECT $18, 'job_created', 'publication_job', id::text,
              jsonb_build_object('destination', destination, 'contentRevision', content_revision, 'dryRun', dry_run, 'status', status)
       FROM inserted
     )
     SELECT * FROM inserted`,
    [
      input.id,
      input.idempotencyKey,
      input.notionPageId,
      input.contentKind,
      input.destination,
      input.destinationAccountId ?? null,
      input.contentRevision,
      input.approvedRevision,
      input.approvalHash,
      input.approvedBy,
      input.synthetic,
      input.dryRun,
      input.scheduledAtUtc,
      JSON.stringify(input.payload),
      JSON.stringify(mediaManifest),
      initialStatus,
      input.maxAttempts ?? 3,
      actor,
    ]
  );

  if (res.rows.length > 0) {
    return { created: true, job: mapJobRow(res.rows[0]) };
  }

  const existing = await db.query<Record<string, any>>(
    `SELECT * FROM dailydeploy.publication_jobs WHERE idempotency_key = $1 LIMIT 1`,
    [input.idempotencyKey]
  );
  return {
    created: false,
    job: existing.rows[0] ? mapJobRow(existing.rows[0]) : null,
  };
}

/**
 * Claims due jobs atomically, recovering expired leases on `status = 'claimed'` jobs.
 * Does NOT reclaim jobs stuck in `status = 'publishing'` — those must be moved to
 * `reconciling` by `reconcileInterruptedPublishingJobs()` to avoid duplicate external writes.
 */
export async function claimDueJobs(
  db: NeonDbClient,
  workerId: string,
  limit = 10,
  leaseSeconds = 120
): Promise<PublicationJobRecord[]> {
  if (await isGlobalPauseEnabled(db)) return [];

  const res = await db.query<Record<string, any>>(
    `UPDATE dailydeploy.publication_jobs
     SET status = 'claimed',
         lease_owner = $1,
         lease_expires_at = now() + ($2 || ' seconds')::interval,
         updated_at = now()
     WHERE id IN (
       SELECT id FROM dailydeploy.publication_jobs
       WHERE synthetic = false
         AND approved_revision IS NOT NULL
         AND approved_revision = content_revision
         AND scheduled_at_utc <= now()
         AND (next_retry_at IS NULL OR next_retry_at <= now())
         AND (
           (status = 'scheduled' AND (lease_expires_at IS NULL OR lease_expires_at <= now()))
           OR (status = 'claimed' AND lease_expires_at <= now())
         )
       ORDER BY scheduled_at_utc ASC
       LIMIT $3
       FOR UPDATE SKIP LOCKED
     )
     RETURNING *`,
    [workerId, String(leaseSeconds), limit]
  );

  return res.rows.map(mapJobRow);
}

/**
 * Lists jobs awaiting automatic deployment verification (`dispatched`, `deploying`, `verifying`).
 */
export async function listJobsAwaitingVerification(
  db: NeonDbClient,
  limit = 20
): Promise<PublicationJobRecord[]> {
  const res = await db.query<Record<string, any>>(
    `SELECT * FROM dailydeploy.publication_jobs
     WHERE status IN ('dispatched', 'deploying', 'verifying')
       AND destination IN ('daily-deploy', 'portfolio')
       AND synthetic = false
     ORDER BY updated_at ASC
     LIMIT $1`,
    [limit]
  );
  return res.rows.map(mapJobRow);
}

/**
 * Atomically transitions a claimed job into `publishing` BEFORE any external HTTP call.
 * If this returns false, the worker no longer owns the lease and MUST NOT execute the adapter.
 */
export async function markJobPublishing(
  db: NeonDbClient,
  jobId: string,
  workerId: string,
  leaseSeconds = 120
): Promise<boolean> {
  const res = await db.query<{ id: string }>(
    `WITH updated AS (
       UPDATE dailydeploy.publication_jobs
       SET status = 'publishing',
           lease_expires_at = now() + ($3 || ' seconds')::interval,
           updated_at = now()
       WHERE id = $1
         AND status = 'claimed'
         AND lease_owner = $2
       RETURNING id
     ),
     audited AS (
       INSERT INTO dailydeploy.studio_audit_log (actor, action, target_type, target_id)
       SELECT $2, 'job_publishing_started', 'publication_job', id::text FROM updated
     )
     SELECT id FROM updated`,
    [jobId, workerId, String(leaseSeconds)]
  );
  return res.rowCount > 0 || res.rows.length > 0;
}

/**
 * Atomically records a verified deployment: transitions a `dispatched`, `deploying`,
 * or `verifying` job to `published`, writes `verified_url`, inserts an immutable
 * `verified` receipt, and logs an audit entry in one Postgres CTE statement.
 */
export async function recordVerifiedWebsitePublication(
  db: NeonDbClient,
  job: { id: string; destination: DestinationId; contentRevision: number; approvalHash: string },
  verifiedUrl: string,
  receiptId: string,
  actor: string,
  verifiedAtUtc = new Date().toISOString()
): Promise<boolean> {
  const res = await db.query<{ id: string }>(
    `WITH updated AS (
       UPDATE dailydeploy.publication_jobs
       SET status = 'published',
           verified_url = $2,
           lease_owner = NULL,
           lease_expires_at = NULL,
           last_error = NULL,
           updated_at = now()
       WHERE id = $1
         AND status IN ('dispatched', 'deploying', 'verifying')
       RETURNING id
     ),
     inserted_receipt AS (
       INSERT INTO dailydeploy.publication_receipts
       (id, job_id, destination, external_post_id, external_url, content_revision, approval_hash, dry_run, outcome, published_at_utc)
       SELECT $3, $1, $4, $2, $2, $5, $6, false, 'verified', $7
       FROM updated
       ON CONFLICT (job_id) DO NOTHING
       RETURNING id
     ),
     audited AS (
       INSERT INTO dailydeploy.studio_audit_log (actor, action, target_type, target_id, details)
       SELECT $8, 'job_verified_published', 'publication_job', id::text,
              jsonb_build_object('verifiedUrl', $2, 'contentRevision', $5)
       FROM updated
     )
     SELECT id FROM updated`,
    [job.id, verifiedUrl, receiptId, job.destination, job.contentRevision, job.approvalHash, verifiedAtUtc, actor]
  );
  return res.rowCount > 0 || res.rows.length > 0;
}

/**
 * Moves jobs whose worker crashed mid-`publishing` (expired lease) into `reconciling`
 * so an operator or reconciler verifies external state instead of blindly republishing.
 */
export async function reconcileInterruptedPublishingJobs(
  db: NeonDbClient,
  actor = 'system-reconciler'
): Promise<PublicationJobRecord[]> {
  const res = await db.query<Record<string, any>>(
    `WITH flagged AS (
       UPDATE dailydeploy.publication_jobs
       SET status = 'reconciling',
           lease_owner = NULL,
           lease_expires_at = NULL,
           last_error = COALESCE(last_error, '') || CASE WHEN COALESCE(last_error, '') = '' THEN '' ELSE ' | ' END
                        || 'Worker lease expired during external publishing; moved to reconciling.',
           updated_at = now()
       WHERE status = 'publishing'
         AND lease_expires_at IS NOT NULL
         AND lease_expires_at <= now()
       RETURNING *
     ),
     audited AS (
       INSERT INTO dailydeploy.studio_audit_log (actor, action, target_type, target_id, details)
       SELECT $1, 'job_lease_expired_reconciling', 'publication_job', id::text,
              jsonb_build_object('destination', destination, 'attempts', attempts)
       FROM flagged
     )
     SELECT * FROM flagged`,
    [actor]
  );

  return res.rows.map(mapJobRow);
}

/**
 * Atomically persists job outcome, immutable receipt (if any), and audit entry in a
 * single Postgres CTE statement while enforcing lease ownership (`lease_owner = expectedLeaseOwner`).
 */
export async function persistJobOutcome(
  db: NeonDbClient,
  job: PublicationJobRecord,
  receipt: PublicationReceiptRecord | undefined,
  actor: string,
  expectedLeaseOwner?: string
): Promise<{ persisted: boolean; conflict?: boolean }> {
  const owner = expectedLeaseOwner ?? job.leaseOwner ?? actor;

  if (receipt) {
    const res = await db.query<{ id: string }>(
      `WITH updated AS (
         UPDATE dailydeploy.publication_jobs
         SET status = $2,
             attempts = $3,
             next_retry_at = $4,
             lease_owner = NULL,
             lease_expires_at = NULL,
             last_error = $5,
             updated_at = now()
         WHERE id = $1
           AND (lease_owner = $6 OR lease_owner IS NULL)
         RETURNING id
       ),
       inserted_receipt AS (
         INSERT INTO dailydeploy.publication_receipts
         (id, job_id, destination, external_post_id, external_url, content_revision, approval_hash, dry_run, outcome, published_at_utc)
         SELECT $7, $1, $8, $9, $10, $11, $12, $13, $14, $15
         FROM updated
         ON CONFLICT (job_id) DO NOTHING
         RETURNING id
       ),
       audited AS (
         INSERT INTO dailydeploy.studio_audit_log (actor, action, target_type, target_id, details)
         SELECT $16, $17, 'publication_job', id::text, $18::jsonb
         FROM updated
       )
       SELECT id FROM updated`,
      [
        job.id,
        job.status,
        job.attempts,
        job.nextRetryAtUtc,
        job.lastError,
        owner,
        receipt.id,
        receipt.destination,
        receipt.externalPostId,
        receipt.externalUrl,
        receipt.contentRevision,
        receipt.approvalHash,
        receipt.dryRun,
        receipt.outcome,
        receipt.publishedAtUtc,
        actor,
        `job_${job.status}`,
        JSON.stringify({ destination: job.destination, dryRun: job.dryRun, attempts: job.attempts, error: job.lastError }),
      ]
    );
    if (res.rowCount === 0 && res.rows.length === 0) {
      return { persisted: false, conflict: true };
    }
    return { persisted: true };
  }

  const res = await db.query<{ id: string }>(
    `WITH updated AS (
       UPDATE dailydeploy.publication_jobs
       SET status = $2,
           attempts = $3,
           next_retry_at = $4,
           lease_owner = NULL,
           lease_expires_at = NULL,
           last_error = $5,
           updated_at = now()
       WHERE id = $1
         AND (lease_owner = $6 OR lease_owner IS NULL)
       RETURNING id
     ),
     audited AS (
       INSERT INTO dailydeploy.studio_audit_log (actor, action, target_type, target_id, details)
       SELECT $7, $8, 'publication_job', id::text, $9::jsonb
       FROM updated
     )
     SELECT id FROM updated`,
    [
      job.id,
      job.status,
      job.attempts,
      job.nextRetryAtUtc,
      job.lastError,
      owner,
      actor,
      `job_${job.status}`,
      JSON.stringify({ destination: job.destination, dryRun: job.dryRun, attempts: job.attempts, error: job.lastError }),
    ]
  );

  if (res.rowCount === 0 && res.rows.length === 0) {
    return { persisted: false, conflict: true };
  }
  return { persisted: true };
}

export async function rescheduleJob(
  db: NeonDbClient,
  jobId: string,
  newScheduledAtUtc: string,
  newApprovalHash: string,
  actor: string
): Promise<boolean> {
  const res = await db.query<{ id: string }>(
    `WITH updated AS (
       UPDATE dailydeploy.publication_jobs
       SET scheduled_at_utc = $2,
           approval_hash = $3,
           next_retry_at = NULL,
           lease_owner = NULL,
           lease_expires_at = NULL,
           updated_at = now()
       WHERE id = $1 AND status IN ('draft', 'approved', 'scheduled')
       RETURNING id
     ),
     audited AS (
       INSERT INTO dailydeploy.studio_audit_log (actor, action, target_type, target_id, details)
       SELECT $4, 'job_rescheduled', 'publication_job', id::text,
              jsonb_build_object('scheduledAtUtc', $2)
       FROM updated
     )
     SELECT id FROM updated`,
    [jobId, newScheduledAtUtc, newApprovalHash, actor]
  );
  return res.rowCount > 0 || res.rows.length > 0;
}

export async function cancelJob(
  db: NeonDbClient,
  jobId: string,
  actor: string
): Promise<boolean> {
  const res = await db.query<{ id: string }>(
    `WITH updated AS (
       UPDATE dailydeploy.publication_jobs
       SET status = 'cancelled', lease_owner = NULL, lease_expires_at = NULL, updated_at = now()
       WHERE id = $1 AND status IN ('draft', 'approved', 'scheduled')
       RETURNING id
     ),
     audited AS (
       INSERT INTO dailydeploy.studio_audit_log (actor, action, target_type, target_id)
       SELECT $2, 'job_cancelled', 'publication_job', id::text FROM updated
     )
     SELECT id FROM updated`,
    [jobId, actor]
  );
  return res.rowCount > 0 || res.rows.length > 0;
}

/**
 * Re-queues a failed non-synthetic job whose approved revision still matches its content revision.
 */
export async function retryFailedJob(
  db: NeonDbClient,
  jobId: string,
  actor: string
): Promise<boolean> {
  const res = await db.query<{ id: string }>(
    `WITH updated AS (
       UPDATE dailydeploy.publication_jobs
       SET status = 'scheduled',
           next_retry_at = now(),
           lease_owner = NULL,
           lease_expires_at = NULL,
           last_error = NULL,
           updated_at = now()
       WHERE id = $1
         AND status = 'failed'
         AND synthetic = false
         AND approved_revision IS NOT NULL
         AND approved_revision = content_revision
       RETURNING id
     ),
     audited AS (
       INSERT INTO dailydeploy.studio_audit_log (actor, action, target_type, target_id)
       SELECT $2, 'job_retried', 'publication_job', id::text FROM updated
     )
     SELECT id FROM updated`,
    [jobId, actor]
  );
  return res.rowCount > 0 || res.rows.length > 0;
}
