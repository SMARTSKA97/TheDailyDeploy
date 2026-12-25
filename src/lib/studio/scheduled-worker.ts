import crypto from 'node:crypto';
import type { NeonDbClient } from '../traffic/db.ts';
import { getPlatformAdapter, type DestinationId, type PlatformAdapter } from './adapters.ts';
import { verifyDeployedWebsitePublication } from './deployment-verifier.ts';
import {
  claimDueJobs,
  isGlobalPauseEnabled,
  listJobsAwaitingVerification,
  markJobPublishing,
  persistJobOutcome,
  recordVerifiedWebsitePublication,
  reconcileInterruptedPublishingJobs,
} from './job-repo.ts';
import { executePublicationJob, type PublicationJobRecord } from './orchestrator.ts';

export interface AuthoritativeRevalidation {
  ok: boolean;
  reason?: string;
}

export interface WorkerCycleResult {
  paused: boolean;
  reconciledCount: number;
  verifiedCount: number;
  claimedCount: number;
  dispatchedCount: number;
  publishedCount: number;
  dryRunCount: number;
  failedCount: number;
  skippedCount: number;
  leaseConflictCount: number;
  errors: Array<{ jobId: string; error: string }>;
}

/**
 * Executes one bounded background publishing cycle:
 * 1. Stops immediately if global pause is enabled.
 * 2. Moves expired `publishing` leases to `reconciling` (never blindly re-publishes unknown writes).
 * 3. Atomically claims due `scheduled` or expired `claimed` jobs.
 * 4. Revalidates authoritative Notion state immediately before external execution.
 * 5. Executes through the destination adapter (no AI dependency; social live adapters remain gated).
 * 6. Persists outcome + receipt + audit atomically while verifying lease ownership.
 */
export async function runScheduledPublishingCycle(
  db: NeonDbClient,
  options: {
    workerId: string;
    limit?: number;
    leaseSeconds?: number;
    now?: Date;
    siteUrl?: string;
    fetchImpl?: typeof fetch;
    adapterFor?: (destination: DestinationId) => PlatformAdapter;
    resolveAdapter?: (job: PublicationJobRecord) => Promise<PlatformAdapter>;
    revalidateNotion?: (job: PublicationJobRecord) => Promise<AuthoritativeRevalidation>;
  }
): Promise<WorkerCycleResult> {
  const result: WorkerCycleResult = {
    paused: false,
    reconciledCount: 0,
    verifiedCount: 0,
    claimedCount: 0,
    dispatchedCount: 0,
    publishedCount: 0,
    dryRunCount: 0,
    failedCount: 0,
    skippedCount: 0,
    leaseConflictCount: 0,
    errors: [],
  };

  if (await isGlobalPauseEnabled(db)) {
    result.paused = true;
    return result;
  }

  const interrupted = await reconcileInterruptedPublishingJobs(db, options.workerId);
  result.reconciledCount = interrupted.length;

  // Automatically verify previously dispatched website deployments via /deployment-manifest.json
  if (options.siteUrl && /^https:\/\//i.test(options.siteUrl.trim())) {
    const awaiting = await listJobsAwaitingVerification(db, options.limit ?? 10);
    for (const pendingJob of awaiting) {
      const check = await verifyDeployedWebsitePublication(
        {
          siteUrl: options.siteUrl,
          slug: String(pendingJob.payload?.slug || ''),
          contentRevision: pendingJob.contentRevision,
          markdown: String(pendingJob.payload?.markdown || ''),
          expectedMediaCount: pendingJob.mediaIds.length,
        },
        { fetchImpl: options.fetchImpl }
      );
      if (check.status === 'verified' && check.verifiedUrl) {
        const saved = await recordVerifiedWebsitePublication(
          db,
          {
            id: pendingJob.id,
            destination: pendingJob.destination,
            contentRevision: pendingJob.contentRevision,
            approvalHash: pendingJob.approvalHash,
          },
          check.verifiedUrl,
          crypto.randomUUID(),
          options.workerId
        );
        if (saved) result.verifiedCount++;
      } else if (check.status === 'mismatch') {
        result.errors.push({ jobId: pendingJob.id, error: check.reason || 'Deployment mismatch' });
      }
    }
  }

  const claimed = await claimDueJobs(
    db,
    options.workerId,
    options.limit ?? 10,
    options.leaseSeconds ?? 120
  );
  result.claimedCount = claimed.length;

  const resolveAdapter = options.adapterFor ?? getPlatformAdapter;
  const now = options.now ?? new Date();

  for (const job of claimed) {
    // Revalidate authoritative Notion revision, approval, and synthetic flag immediately before publishing
    if (options.revalidateNotion) {
      let check: AuthoritativeRevalidation;
      try {
        check = await options.revalidateNotion(job);
      } catch (err) {
        check = {
          ok: false,
          reason: `Authoritative Notion revalidation failed: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
      if (!check.ok) {
        const failedJob: PublicationJobRecord = {
          ...job,
          status: 'failed',
          lastError: check.reason ?? 'Authoritative Notion state no longer approved',
          leaseOwner: null,
          leaseExpiresAtUtc: null,
        };
        const saved = await persistJobOutcome(db, failedJob, undefined, options.workerId, options.workerId);
        if (saved.conflict) {
          result.leaseConflictCount++;
        } else {
          result.failedCount++;
          result.errors.push({ jobId: job.id, error: failedJob.lastError ?? 'Revalidation failed' });
        }
        continue;
      }
    }

    // Persist `publishing` state BEFORE making any external call so a crash after dispatch
    // is caught by `reconcileInterruptedPublishingJobs()` instead of being blindly retried.
    const locked = await markJobPublishing(
      db,
      job.id,
      options.workerId,
      options.leaseSeconds ?? 120
    );
    if (!locked) {
      result.leaseConflictCount++;
      continue;
    }

    const adapter = options.resolveAdapter
      ? await options.resolveAdapter(job)
      : resolveAdapter(job.destination);
    const exec = await executePublicationJob(job, adapter, {
      globalPause: false,
      workerId: options.workerId,
      now,
      leaseMs: (options.leaseSeconds ?? 120) * 1000,
    });

    if (exec.skipped) {
      result.skippedCount++;
      continue;
    }

    const saved = await persistJobOutcome(db, exec.job, exec.receipt, options.workerId, options.workerId);
    if (saved.conflict) {
      result.leaseConflictCount++;
      continue;
    }

    if (exec.job.status === 'dispatched') result.dispatchedCount++;
    else if (exec.job.status === 'published') result.publishedCount++;
    else if (exec.job.status === 'dry-run') result.dryRunCount++;
    else if (exec.job.status === 'failed') {
      result.failedCount++;
      result.errors.push({ jobId: job.id, error: exec.job.lastError ?? 'Job failed' });
    } else if (exec.job.status === 'reconciling') {
      result.reconciledCount++;
    }
  }

  return result;
}
