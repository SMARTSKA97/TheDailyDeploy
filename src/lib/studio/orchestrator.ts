import crypto from 'node:crypto';
import type { DestinationId, PlatformAdapter, PublishPayload } from './adapters.ts';

export type JobStatus =
  | 'draft'
  | 'approved'
  | 'scheduled'
  | 'claimed'
  | 'publishing'
  | 'dispatched'
  | 'deploying'
  | 'verifying'
  | 'reconciling'
  | 'dry-run'
  | 'published'
  | 'failed'
  | 'cancelled'
  | 'manual-ready';

export interface MediaBinding {
  id: string;
  sha256: string;
}

export interface PublicationJobRecord {
  id: string;
  idempotencyKey: string;
  notionPageId: string;
  destination: DestinationId;
  destinationAccountId?: string | null;
  contentRevision: number;
  approvedRevision: number | null;
  approvalHash: string;
  approvedBy: string | null;
  synthetic: boolean;
  dryRun: boolean;
  scheduledAtUtc: string; // ISO UTC
  payload: PublishPayload;
  mediaIds: string[];
  mediaBindings?: MediaBinding[];
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  nextRetryAtUtc: string | null;
  leaseOwner: string | null;
  leaseExpiresAtUtc: string | null;
  lastError: string | null;
}

export interface PublicationReceiptRecord {
  id: string;
  jobId: string;
  destination: DestinationId;
  externalPostId: string | null;
  externalUrl: string | null;
  contentRevision: number;
  approvalHash: string;
  dryRun: boolean;
  outcome: 'published' | 'verified' | 'reconciled' | 'dry-run';
  publishedAtUtc: string;
}

/**
 * Computes a deterministic SHA-256 hash binding approval to the exact payload,
 * destination, destination account, schedule, content revision, ordered media references,
 * and media hashes. Any material change invalidates approval.
 */
export function computeApprovalHash(input: {
  notionPageId: string;
  contentRevision: number;
  destination: DestinationId;
  destinationAccountId?: string | null;
  scheduledAtUtc: string;
  title: string;
  markdown: string;
  mediaIds: string[];
  mediaBindings?: MediaBinding[];
}): string {
  const orderedMedia = input.mediaBindings && input.mediaBindings.length > 0
    ? input.mediaBindings.map((m) => `${m.id}:${m.sha256}`)
    : input.mediaIds;
  const canonical = JSON.stringify({
    notionPageId: input.notionPageId,
    contentRevision: input.contentRevision,
    destination: input.destination,
    destinationAccountId: input.destinationAccountId ?? null,
    scheduledAtUtc: new Date(input.scheduledAtUtc).toISOString(),
    title: input.title,
    contentHash: crypto.createHash('sha256').update(input.markdown, 'utf8').digest('hex'),
    orderedMedia,
  });
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function formatKolkataTime(utcIso: string): string {
  const d = new Date(utcIso);
  if (Number.isNaN(d.getTime())) return utcIso;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

export function computeRetryBackoffMs(attempt: number, baseMs = 60_000): number {
  const exp = Math.max(0, Math.min(6, attempt - 1));
  return baseMs * Math.pow(2, exp);
}

/**
 * Hard pre-flight safety check before any job may be claimed or published.
 * Never allows drafts, synthetic records, unapproved records, mismatched revisions,
 * tampered payloads, future jobs, or jobs still in retry backoff.
 */
export function evaluateJobSafety(
  job: PublicationJobRecord,
  now: Date = new Date()
): { ok: boolean; reason?: string; deferred?: boolean } {
  if (job.synthetic) return { ok: false, reason: 'Synthetic records can never be published' };
  if (job.approvedRevision === null || job.approvedRevision !== job.contentRevision) {
    return { ok: false, reason: 'Approval does not match exact content revision' };
  }
  if (!job.approvedBy) return { ok: false, reason: 'Explicit human approval is required' };
  if (job.status !== 'scheduled' && job.status !== 'claimed') {
    return { ok: false, reason: `Job status "${job.status}" is not eligible for execution` };
  }

  // Due-time enforcement
  const dueMs = Date.parse(job.scheduledAtUtc);
  if (Number.isNaN(dueMs)) return { ok: false, reason: 'Invalid scheduledAtUtc timestamp' };
  if (dueMs > now.getTime()) {
    return { ok: false, deferred: true, reason: `Job is not due until ${job.scheduledAtUtc}` };
  }

  // Retry-time enforcement
  if (job.nextRetryAtUtc) {
    const retryMs = Date.parse(job.nextRetryAtUtc);
    if (Number.isNaN(retryMs)) return { ok: false, reason: 'Invalid nextRetryAtUtc timestamp' };
    if (retryMs > now.getTime()) {
      return { ok: false, deferred: true, reason: `Job retry backoff active until ${job.nextRetryAtUtc}` };
    }
  }

  const expectedHash = computeApprovalHash({
    notionPageId: job.notionPageId,
    contentRevision: job.contentRevision,
    destination: job.destination,
    destinationAccountId: job.destinationAccountId ?? null,
    scheduledAtUtc: job.scheduledAtUtc,
    title: job.payload.title,
    markdown: job.payload.markdown,
    mediaIds: job.mediaIds,
    mediaBindings: job.mediaBindings,
  });
  if (expectedHash !== job.approvalHash) {
    return { ok: false, reason: 'Material edit detected: approval hash mismatch' };
  }
  return { ok: true };
}

/**
 * Executes a single claimed job via its platform adapter with:
 * - Global pause switch enforcement
 * - Active lease protection
 * - Due-time, retry-time, approval-hash, revision, and synthetic safety gates
 * - Strict separation between dry-run executions (`status: 'dry-run'`) and real publications (`status: 'published'`)
 * - Ambiguous-result reconciliation (never blindly retries unknown writes)
 * - Bounded retries with exponential backoff
 */
export async function executePublicationJob(
  job: PublicationJobRecord,
  adapter: PlatformAdapter,
  options: {
    globalPause: boolean;
    workerId: string;
    now?: Date;
    leaseMs?: number;
  }
): Promise<{
  job: PublicationJobRecord;
  receipt?: PublicationReceiptRecord;
  skipped?: string;
}> {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();

  if (options.globalPause) {
    return { job, skipped: 'Global pause switch is enabled' };
  }

  // Prevent overlapping active lease claims
  if (
    job.leaseOwner &&
    job.leaseOwner !== options.workerId &&
    job.leaseExpiresAtUtc &&
    Date.parse(job.leaseExpiresAtUtc) > now.getTime()
  ) {
    return { job, skipped: `Job actively leased by ${job.leaseOwner}` };
  }

  const safety = evaluateJobSafety(job, now);
  if (!safety.ok) {
    if (safety.deferred) {
      return { job, skipped: safety.reason };
    }
    return {
      job: {
        ...job,
        status: 'failed',
        lastError: safety.reason ?? 'Safety gate rejected job',
        leaseOwner: null,
        leaseExpiresAtUtc: null,
      },
    };
  }

  if (adapter.mode === 'manual-queue') {
    return {
      job: {
        ...job,
        status: 'manual-ready',
        leaseOwner: null,
        leaseExpiresAtUtc: null,
      },
    };
  }

  const leaseExpires = new Date(now.getTime() + (options.leaseMs ?? 120_000)).toISOString();
  const claimedJob: PublicationJobRecord = {
    ...job,
    status: 'publishing',
    attempts: job.attempts + 1,
    leaseOwner: options.workerId,
    leaseExpiresAtUtc: leaseExpires,
  };

  const result = await adapter.publish(claimedJob.payload, {
    dryRun: claimedJob.dryRun,
    idempotencyKey: claimedJob.idempotencyKey,
  });

  if (result.outcome === 'dry-run') {
    const receipt: PublicationReceiptRecord = {
      id: crypto.randomUUID(),
      jobId: claimedJob.id,
      destination: claimedJob.destination,
      externalPostId: result.externalPostId ?? null,
      externalUrl: result.externalUrl ?? null,
      contentRevision: claimedJob.contentRevision,
      approvalHash: claimedJob.approvalHash,
      dryRun: true,
      outcome: 'dry-run',
      publishedAtUtc: nowIso,
    };
    return {
      job: {
        ...claimedJob,
        // Dry runs NEVER masquerade as real published records.
        status: 'dry-run',
        lastError: null,
        nextRetryAtUtc: null,
        leaseOwner: null,
        leaseExpiresAtUtc: null,
      },
      receipt,
    };
  }

  if (result.outcome === 'dispatched') {
    // Workflow/dispatch acceptance is NOT publication. No 'published' receipt is issued here;
    // the job waits in 'dispatched' until live deployment verification succeeds.
    return {
      job: {
        ...claimedJob,
        status: 'dispatched',
        lastError: null,
        nextRetryAtUtc: null,
        leaseOwner: null,
        leaseExpiresAtUtc: null,
      },
    };
  }

  if (result.outcome === 'published') {
    const receipt: PublicationReceiptRecord = {
      id: crypto.randomUUID(),
      jobId: claimedJob.id,
      destination: claimedJob.destination,
      externalPostId: result.externalPostId ?? null,
      externalUrl: result.externalUrl ?? null,
      contentRevision: claimedJob.contentRevision,
      approvalHash: claimedJob.approvalHash,
      dryRun: false,
      outcome: 'published',
      publishedAtUtc: nowIso,
    };
    return {
      job: {
        ...claimedJob,
        status: 'published',
        lastError: null,
        nextRetryAtUtc: null,
        leaseOwner: null,
        leaseExpiresAtUtc: null,
      },
      receipt,
    };
  }

  if (result.outcome === 'ambiguous') {
    const rec = await adapter.reconcile(claimedJob.idempotencyKey);
    if (rec.state === 'found') {
      const receipt: PublicationReceiptRecord = {
        id: crypto.randomUUID(),
        jobId: claimedJob.id,
        destination: claimedJob.destination,
        externalPostId: rec.externalPostId ?? null,
        externalUrl: rec.externalUrl ?? null,
        contentRevision: claimedJob.contentRevision,
        approvalHash: claimedJob.approvalHash,
        dryRun: false,
        outcome: 'reconciled',
        publishedAtUtc: nowIso,
      };
      return {
        job: {
          ...claimedJob,
          status: 'published',
          lastError: null,
          leaseOwner: null,
          leaseExpiresAtUtc: null,
        },
        receipt,
      };
    }
    return {
      job: {
        ...claimedJob,
        status: 'reconciling',
        lastError: result.error ?? 'Ambiguous external response; awaiting reconciliation',
        leaseOwner: null,
        leaseExpiresAtUtc: null,
      },
    };
  }

  if (result.outcome === 'transient-error' && claimedJob.attempts < claimedJob.maxAttempts) {
    const retryAt = new Date(now.getTime() + computeRetryBackoffMs(claimedJob.attempts)).toISOString();
    return {
      job: {
        ...claimedJob,
        status: 'scheduled',
        nextRetryAtUtc: retryAt,
        lastError: result.error ?? 'Transient error; retry scheduled',
        leaseOwner: null,
        leaseExpiresAtUtc: null,
      },
    };
  }

  return {
    job: {
      ...claimedJob,
      status: 'failed',
      lastError: result.error ?? 'Permanent publishing failure',
      leaseOwner: null,
      leaseExpiresAtUtc: null,
    },
  };
}
