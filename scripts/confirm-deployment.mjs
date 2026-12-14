#!/usr/bin/env node
import fs from 'node:fs';
import { NotionPublisherClient } from '../src/lib/publishing/notion-client.mjs';
import { loadManifest, saveManifest, confirmDeployingEntries } from '../src/lib/publishing/manifest.mjs';

if (fs.existsSync('.env') && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile('.env');
  } catch {
    // Ignore if .env cannot be parsed or env vars are already provided
  }
}

const args = new Set(process.argv.slice(2));
const markAsFailed = args.has('--failed');
const dryRun = args.has('--dry-run');

const notionToken = process.env.NOTION_TOKEN;
const publicationsDbId = process.env.NOTION_PUBLICATIONS_DB_ID;

async function main() {
  const manifest = loadManifest();
  const deploying = Object.values(manifest.entries).filter((e) => e.status === 'Deploying');

  if (deploying.length === 0) {
    console.log('No entries in Deploying state.');
    return;
  }

  const notionClient =
    notionToken && publicationsDbId
      ? new NotionPublisherClient({ token: notionToken, publicationsDbId })
      : null;

  const now = new Date();
  const nowIso = now.toISOString();

  if (markAsFailed) {
    for (const entry of deploying) {
      if (!dryRun && notionClient && entry.notionPageId) {
        await notionClient.markFailed(entry.notionPageId);
      }
      if (!dryRun) {
        entry.status = 'Failed';
        manifest.history.push({
          action: 'marked_failed',
          id: entry.id,
          revision: entry.revision,
          slug: entry.slug,
          at: nowIso,
        });
      }
    }
    if (!dryRun) saveManifest(manifest);
    console.log(`Marked ${deploying.length} Deploying entry/entries as Failed.`);
    return;
  }

  if (!dryRun) {
    for (const entry of deploying) {
      if (notionClient && entry.notionPageId) {
        await notionClient.markPublished(entry.notionPageId, nowIso, entry.publishedAt || nowIso);
      }
    }
    const confirmed = confirmDeployingEntries(manifest, now);
    saveManifest(manifest);
    console.log(`Confirmed ${confirmed.length} entry/entries as Published.`);
  } else {
    console.log(`[dry-run] Would confirm ${deploying.length} entry/entries as Published.`);
  }
}

main().catch((err) => {
  console.error('confirm-deployment failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
