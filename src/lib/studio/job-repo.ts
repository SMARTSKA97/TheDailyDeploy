import type { NeonDbClient } from '../traffic/db.ts';
import type { DestinationId } from './adapters.ts';
import type { PublicationJobRecord, PublicationReceiptRecord } from './orchestrator.ts';

/**
 * Neon Postgres repository for durable Studio publishing jobs, receipts, global pause,
 * and audit trail. Uses atomic `FOR UPDATE SKIP LOCKED` claiming so overlapping workers
 * can never execute the same publication job twice.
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
  await db.batch([
    {
      text: `INSERT INTO dailydeploy.studio_settings (key, value, updated_by, updated_at)
             VALUES ('global_pause', $1::jsonb, $2, now())
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      params: [JSON.stringify(paused), actor],
    },
    {
      text: `INSERT INTO dailydeploy.studio_audit_log (actor, action, target_type, target_id, details)
             VALUES ($1, 'set_global_pause', 'setting', 'global_pause', $2::jsonb)`,
      params: [actor, JSON.stringify({ paused })],
    },
  ]);
}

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
       WHERE status = 'scheduled'
         AND synthetic = false
         AND approved_revision IS NOT NULL
         AND approved_revision = content_revision
         AND scheduled_at_utc <= now()
         AND (next_retry_at IS NULL OR next_retry_at <= now())
         AND (lease_expires_at IS NULL OR lease_expires_at <= now())
       ORDER BY scheduled_at_utc ASC
       LIMIT $3
       FOR UPDATE SKIP LOCKED
     )
     RETURNING *`,
    [workerId, String(leaseSeconds), limit]
  );

  return res.rows.map((r) => ({
    id: r.id,
    idempotencyKey: r.idempotency_key,
    notionPageId: r.notion_page_id,
    destination: r.destination as DestinationId,
    contentRevision: Number(r.content_revision),
    approvedRevision: r.approved_revision != null ? Number(r.approved_revision) : null,
    approvalHash: r.approval_hash,
    approvedBy: r.approved_by ?? null,
    synthetic: Boolean(r.synthetic),
    dryRun: Boolean(r.dry_run),
    scheduledAtUtc: new Date(r.scheduled_at_utc).toISOString(),
    payload: r.payload_snapshot,
    mediaIds: Array.isArray(r.media_manifest) ? r.media_manifest.map((m: any) => String(m.id ?? m)) : [],
    status: r.status,
    attempts: Number(r.attempts),
    maxAttempts: Number(r.max_attempts),
    nextRetryAtUtc: r.next_retry_at ? new Date(r.next_retry_at).toISOString() : null,
    leaseOwner: r.lease_owner ?? null,
    leaseExpiresAtUtc: r.lease_expires_at ? new Date(r.lease_expires_at).toISOString() : null,
    lastError: r.last_error ?? null,
  }));
}

export async function persistJobOutcome(
  db: NeonDbClient,
  job: PublicationJobRecord,
  receipt: PublicationReceiptRecord | undefined,
  actor: string
): Promise<void> {
  const statements: Array<{ text: string; params: unknown[] }> = [
    {
      text: `UPDATE dailydeploy.publication_jobs
             SET status = $2,
                 attempts = $3,
                 next_retry_at = $4,
                 lease_owner = NULL,
                 lease_expires_at = NULL,
                 last_error = $5,
                 updated_at = now()
             WHERE id = $1`,
      params: [job.id, job.status, job.attempts, job.nextRetryAtUtc, job.lastError],
    },
    {
      text: `INSERT INTO dailydeploy.studio_audit_log (actor, action, target_type, target_id, details)
             VALUES ($1, $2, 'publication_job', $3, $4::jsonb)`,
      params: [
        actor,
        `job_${job.status}`,
        job.id,
        JSON.stringify({ destination: job.destination, dryRun: job.dryRun, attempts: job.attempts, error: job.lastError }),
      ],
    },
  ];

  if (receipt) {
    statements.push({
      text: `INSERT INTO dailydeploy.publication_receipts
             (id, job_id, destination, external_post_id, external_url, content_revision, approval_hash, dry_run, outcome, published_at_utc)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
             ON CONFLICT (job_id) DO NOTHING`,
      params: [
        receipt.id,
        receipt.jobId,
        receipt.destination,
        receipt.externalPostId,
        receipt.externalUrl,
        receipt.contentRevision,
        receipt.approvalHash,
        receipt.dryRun,
        receipt.outcome,
        receipt.publishedAtUtc,
      ],
    });
  }

  await db.batch(statements);
}

export async function cancelJob(
  db: NeonDbClient,
  jobId: string,
  actor: string
): Promise<boolean> {
  const res = await db.query(
    `UPDATE dailydeploy.publication_jobs
     SET status = 'cancelled', lease_owner = NULL, lease_expires_at = NULL, updated_at = now()
     WHERE id = $1 AND status IN ('draft', 'approved', 'scheduled')`,
    [jobId]
  );
  if (res.rowCount > 0) {
    await db.query(
      `INSERT INTO dailydeploy.studio_audit_log (actor, action, target_type, target_id)
       VALUES ($1, 'job_cancelled', 'publication_job', $2)`,
      [actor, jobId]
    );
    return true;
  }
  return false;
}
