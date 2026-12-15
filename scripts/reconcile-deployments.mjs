#!/usr/bin/env node
import {
  loadManifest,
  saveManifest,
  loadDeployReceipt,
  confirmDeployingEntries,
  appendRunLedgerEntry,
} from '../src/lib/publishing/manifest.mjs';
import { NotionPublisherClient } from '../src/lib/publishing/notion-client.mjs';

/**
 * Reconciles stuck or unconfirmed Deploying entries against deploy-receipt.json.
 * - Entries matching a verified deploy receipt are idempotently confirmed Published.
 * - Entries older than staleMinutes without a receipt are marked Failed when --mark-stale-failed is set.
 */
export async function reconcileDeployments(options = {}) {
  const {
    dataDir,
    now = new Date(),
    staleMinutes = 30,
    markStaleFailed = false,
    dryRun = false,
    notionClient = null,
  } = options;

  const manifest = loadManifest(dataDir);
  const receipt = loadDeployReceipt(dataDir);
  const verifiedSet = new Set(
    (receipt?.verifiedEntries || []).map((e) => `${e.id}:${e.revision}`),
  );

  const deploying = Object.values(manifest.entries).filter((e) => e.status === 'Deploying');
  const confirmed = [];
  const failed = [];
  const pending = [];

  const nowIso = now.toISOString();
  const staleCutoffMs = now.getTime() - staleMinutes * 60_000;

  for (const entry of deploying) {
    const key = `${entry.id}:${entry.revision}`;
    if (verifiedSet.has(key)) {
      if (!dryRun && notionClient && entry.notionPageId) {
        await notionClient.markPublished(entry.notionPageId, nowIso, entry.publishedAt || nowIso);
      }
      confirmed.push(entry);
      continue;
    }

    const claimedMs = entry.claimedAt ? Date.parse(entry.claimedAt) : 0;
    if (markStaleFailed && claimedMs > 0 && claimedMs <= staleCutoffMs) {
      if (!dryRun && notionClient && entry.notionPageId) {
        await notionClient.markFailed(entry.notionPageId);
      }
      if (!dryRun) {
        entry.status = 'Failed';
        manifest.history.push({
          action: 'reconciled_failed',
          id: entry.id,
          revision: entry.revision,
          slug: entry.slug,
          at: nowIso,
        });
      }
      failed.push(entry);
    } else {
      pending.push(entry);
    }
  }

  if (!dryRun && confirmed.length > 0) {
    // Only confirm those that matched verifiedSet
    for (const entry of confirmed) {
      entry.status = 'Published';
      entry.deployedAt = nowIso;
      if (!entry.publishedAt) entry.publishedAt = nowIso;
      manifest.completedClaims[keyFor(entry)] = nowIso;
      manifest.history.push({
        action: 'reconciled_published',
        id: entry.id,
        revision: entry.revision,
        slug: entry.slug,
        at: nowIso,
      });
    }
  }

  if (!dryRun && (confirmed.length > 0 || failed.length > 0)) {
    saveManifest(manifest, dataDir);
    appendRunLedgerEntry(
      {
        runId: `reconcile-${nowIso}`,
        startedAt: nowIso,
        status: 'reconciled',
        confirmed: confirmed.map((e) => `${e.id}:${e.revision}`),
        failed: failed.map((e) => `${e.id}:${e.revision}`),
      },
      dataDir,
    );
  }

  return {
    confirmedCount: confirmed.length,
    failedCount: failed.length,
    pendingCount: pending.length,
  };
}

function keyFor(entry) {
  return `${entry.id}:${entry.revision}`;
}

const isMain = process.argv[1] && process.argv[1].endsWith('reconcile-deployments.mjs');
if (isMain) {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has('--dry-run');
  const markStaleFailed = args.has('--mark-stale-failed');
  const notionToken = process.env.NOTION_TOKEN;
  const publicationsDbId = process.env.NOTION_PUBLICATIONS_DB_ID;
  const notionClient =
    notionToken && publicationsDbId
      ? new NotionPublisherClient({ token: notionToken, publicationsDbId })
      : null;

  reconcileDeployments({ dryRun, markStaleFailed, notionClient })
    .then((res) => console.log(JSON.stringify(res, null, 2)))
    .catch((err) => {
      console.error('reconcile-deployments failed:', err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
