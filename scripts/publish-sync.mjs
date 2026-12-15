#!/usr/bin/env node
import { NotionPublisherClient } from '../src/lib/publishing/notion-client.mjs';
import { resolveNotionCredentials, discoverPublicationsDbId } from '../src/lib/publishing/notion-credentials.mjs';
import { loadMockFixtureCandidates, runSyncPipeline } from '../src/lib/publishing/sync-pipeline.mjs';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const sourceArg = process.argv.find((a) => a.startsWith('--source='))?.split('=')[1] || 'auto';

const creds = resolveNotionCredentials({ allowLocalVault: false });
const notionToken = creds.token;
let publicationsDbId = creds.publicationsDbId;
const allowedMediaHosts = process.env.ALLOWED_MEDIA_HOSTS
  ? process.env.ALLOWED_MEDIA_HOSTS.split(',').map((s) => s.trim()).filter(Boolean)
  : null;

async function main() {
  let useNotion = false;
  if (sourceArg === 'notion') {
    useNotion = true;
  } else if (sourceArg === 'fixtures') {
    useNotion = false;
  } else {
    useNotion = Boolean(notionToken && (publicationsDbId || creds.parentPageId));
  }

  if (!useNotion && !dryRun) {
    console.error(
      'Refusing non-dry-run sync without NOTION_TOKEN and NOTION_PUBLICATIONS_DB_ID (or NOTION_PARENT_PAGE_ID). Use --dry-run --source=fixtures for offline testing.',
    );
    process.exit(1);
  }

  if (!dryRun && process.env.CI === 'true' && process.env.ENABLE_PRODUCTION_DEPLOY !== 'true') {
    console.error('Refusing non-dry-run sync in CI when ENABLE_PRODUCTION_DEPLOY is not "true".');
    process.exit(1);
  }

  let candidates = [];
  let archivedIds = [];
  let notionClient = null;

  if (useNotion) {
    if (!publicationsDbId && creds.parentPageId) {
      publicationsDbId = await discoverPublicationsDbId(notionToken, creds.parentPageId);
    }
    notionClient = new NotionPublisherClient({
      token: notionToken,
      publicationsDbId,
    });

    let availablePages;
    try {
      availablePages = await notionClient.queryPublicationsByStatus('Available to Deploy');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('is a page, not a database')) {
        publicationsDbId = await discoverPublicationsDbId(notionToken, publicationsDbId);
        notionClient = new NotionPublisherClient({
          token: notionToken,
          publicationsDbId,
        });
        availablePages = await notionClient.queryPublicationsByStatus('Available to Deploy');
      } else {
        throw err;
      }
    }
    for (const page of availablePages) {
      candidates.push(await notionClient.mapPublicationPageToCandidate(page));
    }

    const archivedPages = await notionClient.queryPublicationsByStatus('Archived');
    for (const page of archivedPages) {
      const mapped = await notionClient.mapPublicationPageToCandidate(page);
      if (mapped.candidate.id) {
        archivedIds.push(mapped.candidate.id);
      }
    }
  } else {
    candidates = loadMockFixtureCandidates();
  }

  const report = await runSyncPipeline({
    candidates,
    archivedIds,
    dryRun,
    allowedMediaHosts,
    notionClient,
  });

  console.log(JSON.stringify(report, null, 2));

  if (report.errors.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('publish-sync failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
