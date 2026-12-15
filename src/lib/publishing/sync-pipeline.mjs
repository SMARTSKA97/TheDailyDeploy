import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCandidate, projectToPublic } from './contract.mjs';
import { syncMediaAssets, promoteStagedMedia, cleanupStagedMedia } from './media-sync.mjs';
import { computeCandidateSnapshotHash } from './notion-client.mjs';
import {
  loadManifest,
  saveManifest,
  writePendingRelease,
  appendRunLedgerEntry,
  isClaimCompleted,
  upsertPublishedEntry,
  unpublishEntry,
} from './manifest.mjs';

const __dirname = import.meta.url ? path.dirname(fileURLToPath(import.meta.url)) : '';
const FIXTURES_PATH = __dirname
  ? path.join(__dirname, 'fixtures', 'mock-candidates.json')
  : path.join(process.cwd(), 'src', 'lib', 'publishing', 'fixtures', 'mock-candidates.json');

export function loadMockFixtureCandidates() {
  const raw = JSON.parse(fs.readFileSync(FIXTURES_PATH, 'utf8'));
  return raw.candidates || [];
}

/**
 * Runs the Daily Deploy publication sync pipeline.
 * - Validates every candidate against candidate.schema.json + cross-field & UTC clock gates.
 * - Skips already-completed (id, revision) claims.
 * - Rechecks and claims in Notion before writing manifest/entries.
 * - Projects strictly to public.schema.json allowlisted fields.
 * - Mirrors cleared media assets durably.
 * - Handles explicit unpublishing of Archived rows.
 *
 * @param {{
 *   candidates: Array<{ notionPageId: string | null, candidate: Record<string, any> }>,
 *   archivedIds?: string[],
 *   dryRun?: boolean,
 *   now?: Date,
 *   dataDir?: string,
 *   mediaDir?: string,
 *   allowedMediaHosts?: string[] | null,
 *   notionClient?: import('./notion-client.mjs').NotionPublisherClient | null,
 *   fetchImpl?: typeof fetch
 * }} params
 */
export async function runSyncPipeline(params) {
  const {
    candidates,
    archivedIds = [],
    dryRun = false,
    now = new Date(),
    dataDir,
    mediaDir,
    allowedMediaHosts = null,
    notionClient = null,
    fetchImpl,
  } = params;

  const manifest = loadManifest(dataDir);
  const unpublishedSlugs = [];
  const report = {
    dryRun,
    timestamp: now.toISOString(),
    accepted: [],
    rejected: [],
    skipped: [],
    unpublished: [],
    errors: [],
  };

  // 1. Process explicit unpublishing for Archived rows
  for (const archivedId of archivedIds) {
    if (manifest.entries[archivedId]) {
      const archivedSlug = manifest.entries[archivedId].slug;
      if (!dryRun) {
        unpublishEntry(manifest, archivedId, dataDir, now);
        if (archivedSlug) unpublishedSlugs.push(archivedSlug);
      }
      report.unpublished.push(archivedId);
    }
  }

  // 2. Process Available to Deploy candidates
  for (const item of candidates) {
    const { notionPageId, candidate } = item;
    const id = candidate?.id || 'unknown';
    const revision = candidate?.revision;

    if (id !== 'unknown' && typeof revision === 'number' && isClaimCompleted(manifest, id, revision)) {
      report.skipped.push({ id, revision, reason: 'Claim already completed in manifest' });
      continue;
    }

    const validation = validateCandidate(candidate, { now, allowedMediaHosts });
    if (!validation.valid) {
      report.rejected.push({ id, revision, slug: candidate?.slug, errors: validation.errors });
      continue;
    }

    const projection = projectToPublic(candidate);
    if (!projection.valid || !projection.record) {
      report.rejected.push({ id, revision, slug: candidate?.slug, errors: projection.errors });
      continue;
    }

    const stageDir = !dryRun
      ? path.join(mediaDir || path.join(process.cwd(), 'public', 'media', 'publications'), '.staging')
      : null;

    try {
      // Stage media assets first (dry-run validates URLs without downloading)
      const stagedMedia = await syncMediaAssets(projection.record.id, projection.record.media, {
        dryRun,
        mediaDir,
        stageDir,
        allowedMediaHosts,
        fetchImpl,
      });

      if (!dryRun) {
        // Recheck full snapshot & dependencies immediately before claiming in Notion
        if (notionClient && notionPageId) {
          const snapshotHash = computeCandidateSnapshotHash(candidate);
          const claim = await notionClient.recheckAndClaim(
            notionPageId,
            candidate.revision,
            snapshotHash,
            now,
          );
          if (!claim.claimed) {
            cleanupStagedMedia(path.join(stageDir, projection.record.id));
            report.rejected.push({ id, revision, slug: candidate.slug, errors: [claim.reason] });
            continue;
          }
        }
      }

      const mediaMeta = !dryRun
        ? promoteStagedMedia(projection.record.id, stagedMedia, mediaDir)
        : stagedMedia;

      // Rewrite media URLs in public record to durable local path when mirrored
      const publicRecord = {
        ...projection.record,
        media: projection.record.media.map((m, idx) => ({
          ...m,
          url: mediaMeta[idx]?.localPath
            ? `https://thedailydeploy.com${mediaMeta[idx].localPath}`
            : m.url,
        })),
      };

      if (!dryRun) {
        upsertPublishedEntry(manifest, publicRecord, {
          status: notionClient ? 'Deploying' : 'Published',
          notionPageId,
          mediaMeta,
          dataDir,
          now,
        });
      }

      report.accepted.push({
        id: publicRecord.id,
        revision: publicRecord.revision,
        slug: publicRecord.slug,
        title: publicRecord.title,
        mediaCount: publicRecord.media.length,
      });
    } catch (err) {
      if (stageDir) {
        cleanupStagedMedia(path.join(stageDir, projection.record.id));
      }
      report.errors.push({
        id,
        revision,
        slug: candidate?.slug,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (!dryRun) {
    saveManifest(manifest, dataDir);
    const deployingEntries = Object.values(manifest.entries)
      .filter((e) => e.status === 'Deploying')
      .map((e) => ({ id: e.id, revision: e.revision, slug: e.slug, contentHash: e.contentHash }));
    writePendingRelease(
      {
        timestamp: now.toISOString(),
        deployingEntries,
        unpublishedSlugs,
      },
      dataDir,
    );
    appendRunLedgerEntry(
      {
        runId: `run-${now.toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`,
        startedAt: now.toISOString(),
        status: deployingEntries.length > 0 ? 'deploying' : 'no-op',
        claimedEntries: deployingEntries,
        unpublishedSlugs,
      },
      dataDir,
    );
  }

  return report;
}
