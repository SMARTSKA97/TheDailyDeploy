import crypto from 'node:crypto';
import type { DestinationId, PlatformAdapter, PublishPayload } from './adapters.ts';

export type JobStatus =
  | 'draft'
  | 'approved'
  | 'scheduled'
  | 'claimed'
  | 'publishing'
  | 'reconciling'
  | 'published'
  | 'failed'
  | 'cancelled'
  | 'manual-ready';

export interface PublicationJobRecord {
  id: string;
  idempotencyKey: string;
  notionPageId: string;
  destination: DestinationId;
  contentRevision: number;
  approvedRevision: number | null;
  approvalHash: string;
  approvedBy: string | null;
  synthetic: boolean;
  dryRun: boolean;
  scheduledAtUtc: string; // ISO UTC
  payload: PublishPayload;
  mediaIds: string[];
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
 * Computes a deterministic SHA-256 hash binding approval to exact content, revision,
 * media set, destination, and UTC scheduled timestamp. Any material change invalidates approval.
 */
export function computeApprovalHash(input: {
  notionPageId: string;
  contentRevision: number;
  destination: DestinationId;
  scheduledAtUtc: string;
  title: string;
  markdown: string;
  mediaIds: string[];
}): string {
  const canonical = JSON.stringify({
    notionPageId: input.notionPageId,
    contentRevision: input.contentRevision,
    destination: input.destination,
    scheduledAtUtc: new Date(input.scheduledAtUtc).toISOString(),
    title: input.title,
    contentHash: crypto.createHash('sha256').update(input.markdown, 'utf8').digest('hex'),
    mediaIds: [...input.mediaIds].sort(),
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
 * Never allows drafts, synthetic records, unapproved records, or mismatched revisions.
 */
export function evaluateJobSafety(job: PublicationJobRecord): { ok: boolean; reason?: string } {
  if (job.synthetic) return { ok: false, reason: 'Synthetic records can never be published' };
  if (job.approvedRevision === null || job.approvedRevision !== job.contentRevision) {
    return { ok: false, reason: 'Approval does not match exact content revision' };
  }
  if (!job.approvedBy) return { ok: false, reason: 'Explicit human approval is required' };
  const expectedHash = computeApprovalHash({
    notionPageId: job.notionPageId,
    contentRevision: job.contentRevision,
    destination: job.destination,
    scheduledAtUtc: job.scheduledAtUtc,
    title: job.payload.title,
    markdown: job.payload.markdown,
    mediaIds: job.mediaIds,
  });
  if (expectedHash !== job.approvalHash) {
    return { ok: false, reason: 'Material edit detected: approval hash mismatch' };
  }
  if (job.status !== 'scheduled' && job.status !== 'claimed') {
    return { ok: false, reason: `Job status "${job.status}" is not eligible for execution` };
  }
  return { ok: true };
}

/**
 * Executes a single claimed job via its platform adapter with:
 * - Global pause switch enforcement
 * - Approval/revision/synthetic safety gate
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

  const safety = evaluateJobSafety(job);
  if (!safety.ok) {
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

  if (result.outcome === 'published' || result.outcome === 'dry-run') {
    const receipt: PublicationReceiptRecord = {
      id: crypto.randomUUID(),
      jobId: claimedJob.id,
      destination: claimedJob.destination,
      externalPostId: result.externalPostId ?? null,
      externalUrl: result.externalUrl ?? null,
      contentRevision: claimedJob.contentRevision,
      approvalHash: claimedJob.approvalHash,
      dryRun: claimedJob.dryRun,
      outcome: result.outcome === 'dry-run' ? 'dry-run' : 'published',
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
    // Attempt safe reconciliation instead of blind retry to prevent duplicate posts.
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
        dryRun: claimedJob.dryRun,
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
