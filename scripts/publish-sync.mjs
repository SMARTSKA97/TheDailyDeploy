#!/usr/bin/env node
import { NotionPublisherClient } from '../src/lib/publishing/notion-client.mjs';
import { resolveNotionCredentials, discoverPublicationsDbId } from '../src/lib/publishing/notion-credentials.mjs';
import { loadMockFixtureCandidates, runSyncPipeline } from '../src/lib/publishing/sync-pipeline.mjs';
import { evaluateDispatchPolicy, filterCorrelatedCandidates } from '../src/lib/publishing/dispatch-policy.mjs';

const args = new Set(process.argv.slice(2));
const getArg = (prefix) => process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) || '';

const dryRunFlag = args.has('--dry-run');
const targetArg = getArg('--target=') || process.env.DEPLOY_TARGET || (dryRunFlag ? 'dry-run' : 'production');
const sourceArg = getArg('--source=') || 'auto';
const publicationId = getArg('--publication-id=') || process.env.PUBLICATION_ID || '';
const approvedRevision = getArg('--approved-revision=') || process.env.APPROVED_REVISION || '';
const contentFingerprint = getArg('--content-fingerprint=') || process.env.CONTENT_FINGERPRINT || '';

const creds = resolveNotionCredentials({ allowLocalVault: false });
const notionToken = creds.token;
let publicationsDbId = creds.publicationsDbId;
const allowedMediaHosts = process.env.ALLOWED_MEDIA_HOSTS
  ? process.env.ALLOWED_MEDIA_HOSTS.split(',').map((s) => s.trim()).filter(Boolean)
  : null;

async function main() {
  const policy = evaluateDispatchPolicy({
    target: targetArg,
    dryRun: dryRunFlag ? 'true' : (targetArg === 'dry-run' ? 'true' : 'false'),
    eventName: process.env.GITHUB_EVENT_NAME || 'workflow_dispatch',
    enableStagingDeploy: process.env.CI === 'true' ? process.env.ENABLE_STAGING_DEPLOY : 'true',
    enableProductionDeploy: process.env.CI === 'true' ? process.env.ENABLE_PRODUCTION_DEPLOY : 'true',
  });
  if (!policy.ok) {
    console.error(`Refusing publish-sync: ${policy.error}`);
    process.exit(1);
  }

  let useNotion = false;
  if (sourceArg === 'notion') {
    useNotion = true;
  } else if (sourceArg === 'fixtures') {
    useNotion = false;
  } else {
    useNotion = Boolean(notionToken && (publicationsDbId || creds.parentPageId));
  }

  if (!useNotion && !policy.dryRun) {
    console.error(
      'Refusing non-dry-run sync without NOTION_TOKEN and NOTION_PUBLICATIONS_DB_ID (or NOTION_PARENT_PAGE_ID). Use --dry-run --source=fixtures for offline testing.',
    );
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

    // Only query archived unpublishes on production sync (never during single-publication staging tests)
    if (policy.canMutateNotion && !publicationId) {
      const archivedPages = await notionClient.queryPublicationsByStatus('Archived');
      for (const page of archivedPages) {
        const mapped = await notionClient.mapPublicationPageToCandidate(page);
        if (mapped.candidate.id) {
          archivedIds.push(mapped.candidate.id);
        }
      }
    }
  } else {
    candidates = loadMockFixtureCandidates();
  }

  // Enforce single-publication workflow correlation when publication_id is supplied
  const correlated = filterCorrelatedCandidates(candidates, {
    publicationId,
    approvedRevision,
    contentFingerprint,
  });
  if (!correlated.ok) {
    console.error(`Correlation gate failed: ${correlated.error}`);
    process.exit(1);
  }

  const report = await runSyncPipeline({
    candidates: correlated.candidates,
    archivedIds,
    // Keep staging strictly read-only against Notion so production state is never mutated
    dryRun: policy.dryRun,
    allowedMediaHosts,
    notionClient: policy.canMutateNotion ? notionClient : null,
  });

  console.log(JSON.stringify({ target: policy.target, correlated: correlated.correlated, ...report }, null, 2));

  if (report.errors.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('publish-sync failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
