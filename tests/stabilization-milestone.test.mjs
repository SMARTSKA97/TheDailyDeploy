import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildNotionCreatePayload,
  buildEditorRedirectUrl,
  createManualContentInNotion,
  isValidUuid,
  registerMediaAssetInNotion,
} from '../src/lib/studio/notion-creator.ts';
import { revalidateJobAgainstNotion } from '../src/lib/studio/notion-revalidator.ts';
import crypto from 'node:crypto';
import { createGitHubDispatchWebsiteAdapter } from '../src/lib/studio/github-dispatch-adapter.ts';
import { createLinkedInAdapter } from '../src/lib/studio/linkedin-adapter.ts';
import { createDevToAdapter } from '../src/lib/studio/devto-adapter.ts';
import { createFacebookAdapter } from '../src/lib/studio/facebook-adapter.ts';
import { createXAdapter } from '../src/lib/studio/x-adapter.ts';
import { sendFailureAlert } from '../src/lib/studio/notifications.ts';
import { encryptCredentials } from '../src/lib/studio/credentials.ts';
import { resolveAdapterForJob } from '../src/lib/studio/adapter-resolver.ts';
import { verifyDeployedWebsitePublication } from '../src/lib/studio/deployment-verifier.ts';
import {
  claimDueJobs,
  createPublicationJob,
  markJobPublishing,
  persistJobOutcome,
  recordVerifiedWebsitePublication,
  reconcileInterruptedPublishingJobs,
} from '../src/lib/studio/job-repo.ts';
import { runScheduledPublishingCycle } from '../src/lib/studio/scheduled-worker.ts';
import { computeApprovalHash } from '../src/lib/studio/orchestrator.ts';
import { buildZipArchive as zipFromLegacy, readZipEntries } from '../src/lib/studio/zip.ts';
import { buildZipArchive as zipFromCanonical } from '../src/lib/studio/zip-writer.ts';

const DB_PUB = '11111111-1111-4111-8111-111111111111';
const DB_CAL = '22222222-2222-4222-8222-222222222222';
const DB_JRN = '33333333-3333-4333-8333-333333333333';
const DB_STY = '44444444-4444-4444-8444-444444444444';

test('notion-creator generates RFC-4122 UUID Stable IDs and correct editor redirect URLs', () => {
  const built = buildNotionCreatePayload(DB_PUB, {
    kind: 'article',
    title: 'Atomic Publishing Test',
    markdown: '## Problem\nTest body',
  });
  assert.equal(built.ok, true);
  assert.equal(isValidUuid(built.stableId), true, `Expected UUID Stable ID, got ${built.stableId}`);
  assert.equal(built.editorKind, 'publication');
  assert.equal(
    buildEditorRedirectUrl('abc-123', 'article'),
    '/studio/editor/abc-123/?kind=publication'
  );
  assert.equal(
    buildEditorRedirectUrl('abc-123', 'journal'),
    '/studio/editor/abc-123/?kind=journal'
  );
  assert.equal(
    buildEditorRedirectUrl('abc-123', 'story'),
    '/studio/editor/abc-123/?kind=story'
  );
  assert.equal(
    buildEditorRedirectUrl('abc-123', 'social-post'),
    '/studio/editor/abc-123/?kind=calendar'
  );
});

test('notion-creator builds strictly database-specific payloads matching contract/databases.json', () => {
  const jrn = buildNotionCreatePayload(DB_JRN, {
    kind: 'journal',
    title: 'Shipped lease recovery',
    markdown: 'Notes about recovery',
    projectPageId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  });
  assert.equal(jrn.ok, true);
  const jp = jrn.body.properties;
  assert.ok(jp.Notes, 'Journal must use Notes property');
  assert.equal(jp.Markdown, undefined, 'Journal must NOT send Markdown property');
  assert.equal(jp.Slug, undefined);
  assert.equal(jp['Public Approval'], undefined);
  assert.equal(jp.Status.select.name, 'Backlog');
  assert.deepEqual(jp.Project.relation, [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }]);

  const sty = buildNotionCreatePayload(DB_STY, {
    kind: 'story',
    title: 'Zero-downtime migration story',
    markdown: 'Story markdown',
    journalPageId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  });
  assert.equal(sty.ok, true);
  const sp = sty.body.properties;
  assert.ok(sp.Markdown);
  assert.equal(sp.Slug, undefined);
  assert.equal(sp['Public Approval'], undefined);
  assert.equal(sp.Due, undefined);
  assert.equal(sp.Developed, undefined);
  assert.equal(sp.Status.select.name, 'Draft');
  assert.deepEqual(sp.Journal.relation, [{ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }]);

  const soc = buildNotionCreatePayload(DB_CAL, {
    kind: 'social-post',
    title: 'LinkedIn update',
    markdown: 'Post text',
    platform: 'LinkedIn',
  });
  assert.equal(soc.ok, true);
  const cp = soc.body.properties;
  assert.equal(cp.Platform.select.name, 'LinkedIn');
  assert.equal(cp.Slug, undefined, 'Content Calendar must NOT send Slug');
  assert.equal(cp.Developed, undefined, 'Content Calendar must NOT send Developed');
  assert.equal(cp['Public Approval'].checkbox, false);

  const missingPlatform = buildNotionCreatePayload(DB_CAL, {
    kind: 'social-post',
    title: 'Missing platform',
    markdown: 'Post text',
  });
  assert.equal(missingPlatform.ok, false);
});

test('createManualContentInNotion refuses fallback to publications DB when journal/story DB is missing', async () => {
  const res = await createManualContentInNotion(
    { kind: 'journal', title: 'No DB', markdown: 'body' },
    {
      env: {
        NODE_ENV: 'production',
        NOTION_TOKEN: 'secret_test_token',
        NOTION_PUBLICATIONS_DB_ID: DB_PUB,
      },
      fetchImpl: async () => {
        throw new Error('Should not have called Notion API');
      },
    }
  );
  assert.equal(res.ok, false);
  assert.equal(res.statusCode, 500);
  assert.match(res.error, /Development Journal/);
});

test('createManualContentInNotion discovers DBs, links Content Calendar Entry, verifies read-back, and deduplicates retries', async () => {
  const calls = [];
  const createdCalId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const createdPubId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  let existsByStableId = false;

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ method: init.method || 'GET', url: u, body: init.body ? JSON.parse(init.body) : undefined });

    if (u.includes('/blocks/parent-1/children')) {
      return new Response(
        JSON.stringify({
          results: [
            { type: 'child_database', id: DB_PUB, child_database: { title: 'Daily Deploy Publications' } },
            { type: 'child_database', id: DB_CAL, child_database: { title: 'Content Calendar' } },
          ],
          has_more: false,
        }),
        { status: 200 }
      );
    }
    if (u.includes(`/databases/${DB_PUB}/query`)) {
      return new Response(
        JSON.stringify({ results: existsByStableId ? [{ id: createdPubId }] : [] }),
        { status: 200 }
      );
    }
    if (u.endsWith('/pages') && init.method === 'POST') {
      const parsed = JSON.parse(init.body);
      if (parsed.parent.database_id === DB_CAL) {
        return new Response(JSON.stringify({ id: createdCalId }), { status: 200 });
      }
      if (parsed.parent.database_id === DB_PUB) {
        existsByStableId = true;
        return new Response(JSON.stringify({ id: createdPubId }), { status: 200 });
      }
    }
    if (u.endsWith(`/pages/${createdPubId}`) && init.method === 'GET') {
      return new Response(JSON.stringify({ id: createdPubId }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };

  const idemKey = '55555555-5555-4555-8555-555555555555';
  const env = {
    NODE_ENV: 'production',
    NOTION_TOKEN: 'secret_test_token',
    NOTION_PARENT_PAGE_ID: 'parent-1',
  };

  const first = await createManualContentInNotion(
    { kind: 'article', title: 'My First Manual Article', markdown: 'Hello world', idempotencyKey: idemKey },
    { env, fetchImpl: mockFetch }
  );
  assert.equal(first.ok, true);
  assert.equal(first.statusCode, 201);
  assert.equal(first.stableId, idemKey);
  assert.equal(first.calendarEntryPageId, createdCalId);
  assert.equal(first.verified, true);
  assert.equal(first.editorUrl, `/studio/editor/${createdPubId}/?kind=publication`);

  const pubCreateCall = calls.find((c) => c.method === 'POST' && c.url.endsWith('/pages') && c.body.parent.database_id === DB_PUB);
  assert.deepEqual(pubCreateCall.body.properties.Entry.relation, [{ id: createdCalId }]);

  const second = await createManualContentInNotion(
    { kind: 'article', title: 'My First Manual Article', markdown: 'Hello world', idempotencyKey: idemKey },
    { env, fetchImpl: mockFetch }
  );
  assert.equal(second.ok, true);
  assert.equal(second.deduplicated, true);
  assert.equal(second.pageId, createdPubId);
});

test('job-repo recovers expired claimed leases, separates interrupted publishing, preserves bindings, and enforces lease ownership atomically', async () => {
  const queries = [];
  const fakeDb = {
    async query(text, params = []) {
      queries.push({ text, params });
      if (text.includes('studio_settings')) {
        return { rows: [{ value: false }], rowCount: 1 };
      }
      if (text.includes("SET status = 'reconciling'")) {
        return {
          rows: [
            {
              id: 'job-int-1',
              idempotency_key: 'idem-int',
              notion_page_id: 'page-int',
              destination: 'daily-deploy',
              destination_account_id: 'acct-1',
              content_revision: 2,
              approved_revision: 2,
              approval_hash: 'h',
              approved_by: 'admin',
              synthetic: false,
              dry_run: true,
              scheduled_at_utc: '2026-12-25T00:00:00.000Z',
              payload_snapshot: { notionPageId: 'page-int', contentRevision: 2, title: 'T', slug: 't', markdown: 'M' },
              media_manifest: [{ id: 'm1', sha256: 'abc123' }],
              status: 'reconciling',
              attempts: 1,
              max_attempts: 3,
            },
          ],
          rowCount: 1,
        };
      }
      if (text.includes("SET status = 'claimed'")) {
        assert.match(text, /status = 'claimed' AND lease_expires_at <= now\(\)/, 'claimDueJobs must recover expired claimed leases');
        return {
          rows: [
            {
              id: 'job-1',
              idempotency_key: 'idem-1',
              notion_page_id: 'page-1',
              destination: 'daily-deploy',
              destination_account_id: 'acct-site-1',
              content_revision: 1,
              approved_revision: 1,
              approval_hash: 'hash-1',
              approved_by: 'admin@example.com',
              synthetic: false,
              dry_run: true,
              scheduled_at_utc: '2026-12-25T00:00:00.000Z',
              payload_snapshot: { notionPageId: 'page-1', contentRevision: 1, title: 'T', slug: 't', markdown: 'M' },
              media_manifest: [
                { id: 'img-1', sha256: 'sha-1' },
                { id: 'img-2', sha256: 'sha-2' },
              ],
              status: 'claimed',
              attempts: 0,
              max_attempts: 3,
              lease_owner: 'worker-a',
            },
          ],
          rowCount: 1,
        };
      }
      if (text.includes('WITH updated AS')) {
        // Simulate lost lease conflict
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
    async batch() {
      throw new Error('job-repo must NOT rely on sequential HTTP batch() for transactional persistence');
    },
  };

  const reconciled = await reconcileInterruptedPublishingJobs(fakeDb, 'worker-a');
  assert.equal(reconciled.length, 1);
  assert.equal(reconciled[0].status, 'reconciling');

  const claimed = await claimDueJobs(fakeDb, 'worker-a');
  assert.equal(claimed.length, 1);
  assert.equal(claimed[0].destinationAccountId, 'acct-site-1');
  assert.deepEqual(claimed[0].mediaBindings, [
    { id: 'img-1', sha256: 'sha-1' },
    { id: 'img-2', sha256: 'sha-2' },
  ]);

  const outcome = await persistJobOutcome(
    fakeDb,
    claimed[0],
    {
      id: 'rec-1',
      jobId: 'job-1',
      destination: 'daily-deploy',
      externalPostId: 'dry-1',
      externalUrl: 'https://example.invalid/dry-1',
      contentRevision: 1,
      approvalHash: 'hash-1',
      dryRun: true,
      outcome: 'dry-run',
      publishedAtUtc: '2026-12-25T00:05:00.000Z',
    },
    'worker-a',
    'worker-a'
  );
  assert.equal(outcome.persisted, false);
  assert.equal(outcome.conflict, true);

  await assert.rejects(
    () =>
      createPublicationJob(
        fakeDb,
        {
          id: 'job-syn',
          idempotencyKey: 'syn-1',
          notionPageId: 'p',
          contentKind: 'article',
          destination: 'daily-deploy',
          contentRevision: 1,
          approvedRevision: 1,
          approvalHash: 'h',
          approvedBy: 'a',
          synthetic: true,
          dryRun: true,
          scheduledAtUtc: '2026-12-25T00:00:00.000Z',
          payload: { notionPageId: 'p', contentRevision: 1, title: 'T', slug: 't', markdown: 'M' },
          mediaBindings: [],
        },
        'worker-a'
      ),
    /synthetic/i
  );
});

test('runScheduledPublishingCycle revalidates Notion state and records dry-run atomically', async () => {
  const scheduledAtUtc = '2026-12-25T00:00:00.000Z';
  const mediaBindings = [{ id: 'm-1', sha256: 'deadbeef' }];
  const approvalHash = computeApprovalHash({
    notionPageId: 'page-ok',
    contentRevision: 3,
    destination: 'daily-deploy',
    destinationAccountId: 'site-main',
    scheduledAtUtc,
    title: 'Verified Post',
    markdown: 'Content body',
    mediaIds: ['m-1'],
    mediaBindings,
  });

  const persistedOutcomes = [];
  const fakeDb = {
    async query(text, params = []) {
      if (text.includes('studio_settings')) return { rows: [{ value: false }], rowCount: 1 };
      if (text.includes("SET status = 'reconciling'")) return { rows: [], rowCount: 0 };
      if (text.includes("SET status = 'claimed'")) {
        return {
          rows: [
            {
              id: 'job-ok',
              idempotency_key: 'idem-ok',
              notion_page_id: 'page-ok',
              destination: 'daily-deploy',
              destination_account_id: 'site-main',
              content_revision: 3,
              approved_revision: 3,
              approval_hash: approvalHash,
              approved_by: 'owner',
              synthetic: false,
              dry_run: true,
              scheduled_at_utc: scheduledAtUtc,
              payload_snapshot: {
                notionPageId: 'page-ok',
                contentRevision: 3,
                title: 'Verified Post',
                slug: 'verified-post',
                markdown: 'Content body',
              },
              media_manifest: mediaBindings,
              status: 'claimed',
              attempts: 0,
              max_attempts: 3,
              lease_owner: 'worker-1',
            },
          ],
          rowCount: 1,
        };
      }
      if (text.includes("SET status = 'publishing'")) {
        return { rows: [{ id: params[0] }], rowCount: 1 };
      }
      if (text.includes('WITH updated AS')) {
        persistedOutcomes.push({ text, params });
        return { rows: [{ id: params[0] }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    async batch() {
      throw new Error('batch() must not be called');
    },
  };

  const dryCycle = await runScheduledPublishingCycle(fakeDb, {
    workerId: 'worker-1',
    now: new Date('2026-12-25T01:00:00.000Z'),
    revalidateNotion: async () => ({ ok: true }),
  });
  assert.equal(dryCycle.paused, false);
  assert.equal(dryCycle.claimedCount, 1);
  assert.equal(dryCycle.dryRunCount, 1);
  assert.equal(dryCycle.publishedCount, 0);
  assert.equal(persistedOutcomes.length, 1);
  assert.equal(persistedOutcomes[0].params.length, 18, 'Receipt CTE must bind exactly 18 params');
  assert.equal(persistedOutcomes[0].params[1], 'dry-run');

  const blockedCycle = await runScheduledPublishingCycle(fakeDb, {
    workerId: 'worker-1',
    now: new Date('2026-12-25T01:00:00.000Z'),
    revalidateNotion: async () => ({ ok: false, reason: 'Revision changed in Notion' }),
  });
  assert.equal(blockedCycle.failedCount, 1);
  assert.equal(blockedCycle.dryRunCount, 0);
  assert.match(blockedCycle.errors[0].error, /Revision changed/);
});

test('zip.ts is consolidated to re-export canonical DEFLATE zip-writer.ts', () => {
  assert.equal(zipFromLegacy, zipFromCanonical);
  const buf = zipFromLegacy([{ name: 'hello.txt', data: 'world' }]);
  const entries = readZipEntries(buf);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].name, 'hello.txt');
  assert.equal(entries[0].data.toString('utf8'), 'world');
});

test('revalidateJobAgainstNotion verifies approval, revision, synthetic, status, content, due, media order, and hash', async () => {
  const scheduledAtUtc = '2026-12-25T00:00:00.000Z';
  const mediaIds = ['11111111-1111-4111-8111-111111111111'];
  const approvalHash = computeApprovalHash({
    notionPageId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    contentRevision: 2,
    destination: 'daily-deploy',
    destinationAccountId: null,
    scheduledAtUtc,
    title: 'Valid Post',
    markdown: 'Body text',
    mediaIds,
  });
  const baseJob = {
    id: 'job-rv',
    idempotencyKey: 'idem-rv',
    notionPageId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    destination: 'daily-deploy',
    destinationAccountId: null,
    contentRevision: 2,
    approvedRevision: 2,
    approvalHash,
    approvedBy: 'admin',
    synthetic: false,
    dryRun: true,
    scheduledAtUtc,
    payload: { notionPageId: 'a', contentRevision: 2, title: 'Valid Post', slug: 'valid-post', markdown: 'Body text' },
    mediaIds,
    status: 'claimed',
    attempts: 0,
    maxAttempts: 3,
    nextRetryAtUtc: null,
    leaseOwner: 'w',
    leaseExpiresAtUtc: null,
    lastError: null,
  };
  const env = { NODE_ENV: 'production', NOTION_TOKEN: 'secret_test_token' };

  const okRes = await revalidateJobAgainstNotion(baseJob, {
    env,
    fetchImpl: async (url) => {
      if (String(url).includes(mediaIds[0])) {
        return new Response(
          JSON.stringify({
            archived: false,
            properties: { Synthetic: { checkbox: false }, Status: { select: { name: 'Cleared' } } },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          archived: false,
          properties: {
            Synthetic: { checkbox: false },
            'Public Approval': { checkbox: true },
            Revision: { number: 2 },
            'Approved Revision': { number: 2 },
            Status: { select: { name: 'Available to Deploy' } },
            Name: { title: [{ plain_text: 'Valid Post' }] },
            Slug: { rich_text: [{ plain_text: 'valid-post' }] },
            Markdown: { rich_text: [{ plain_text: 'Body text' }] },
            Due: { date: { start: scheduledAtUtc } },
            Media: { relation: [{ id: mediaIds[0] }] },
          },
        }),
        { status: 200 }
      );
    },
  });
  assert.equal(okRes.ok, true);

  const privateMediaRes = await revalidateJobAgainstNotion(baseJob, {
    env,
    fetchImpl: async (url) => {
      if (String(url).includes(mediaIds[0])) {
        return new Response(
          JSON.stringify({
            archived: false,
            properties: { Synthetic: { checkbox: false }, Status: { select: { name: 'Private' } } },
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          archived: false,
          properties: {
            Synthetic: { checkbox: false },
            'Public Approval': { checkbox: true },
            Revision: { number: 2 },
            'Approved Revision': { number: 2 },
            Status: { select: { name: 'Available to Deploy' } },
            Name: { title: [{ plain_text: 'Valid Post' }] },
            Slug: { rich_text: [{ plain_text: 'valid-post' }] },
            Markdown: { rich_text: [{ plain_text: 'Body text' }] },
            Due: { date: { start: scheduledAtUtc } },
            Media: { relation: [{ id: mediaIds[0] }] },
          },
        }),
        { status: 200 }
      );
    },
  });
  assert.equal(privateMediaRes.ok, false);
  assert.match(privateMediaRes.reason, /Cleared/);

  const editedRes = await revalidateJobAgainstNotion(baseJob, {
    env,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          archived: false,
          properties: {
            Synthetic: { checkbox: false },
            'Public Approval': { checkbox: true },
            Revision: { number: 2 },
            'Approved Revision': { number: 2 },
            Status: { select: { name: 'Available to Deploy' } },
            Name: { title: [{ plain_text: 'Valid Post' }] },
            Slug: { rich_text: [{ plain_text: 'valid-post' }] },
            Markdown: { rich_text: [{ plain_text: 'Tampered directly in Notion!' }] },
            Due: { date: { start: scheduledAtUtc } },
            Media: { relation: [{ id: mediaIds[0] }] },
          },
        }),
        { status: 200 }
      ),
  });
  assert.equal(editedRes.ok, false);
  assert.match(editedRes.reason, /Markdown body changed/);

  const driftedRes = await revalidateJobAgainstNotion(baseJob, {
    env,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          archived: false,
          properties: {
            Synthetic: { checkbox: false },
            'Public Approval': { checkbox: true },
            Revision: { number: 3 },
            'Approved Revision': { number: 2 },
            Status: { select: { name: 'Draft' } },
          },
        }),
        { status: 200 }
      ),
  });
  assert.equal(driftedRes.ok, false);
  assert.match(driftedRes.reason, /Revision drift/);
});

test('registerMediaAssetInNotion creates Private Media Library row with UUID Stable ID', async () => {
  let capturedBody;
  const res = await registerMediaAssetInNotion(
    {
      name: 'dashboard-screenshot.png',
      alt: 'Studio dashboard screenshot',
      storyPageId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    },
    {
      env: {
        NODE_ENV: 'production',
        NOTION_TOKEN: 'secret_test_token',
        NOTION_MEDIA_DB_ID: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      },
      fetchImpl: async (_url, init) => {
        capturedBody = JSON.parse(init.body);
        return new Response(JSON.stringify({ id: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }), { status: 200 });
      },
    }
  );
  assert.equal(res.ok, true);
  assert.equal(isValidUuid(res.stableId), true);
  assert.equal(capturedBody.properties.Status.select.name, 'Private');
  assert.equal(capturedBody.properties.Synthetic.checkbox, false);
  assert.equal(capturedBody.properties.Alt.rich_text[0].text.content, 'Studio dashboard screenshot');
  assert.deepEqual(capturedBody.properties.Story.relation, [{ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }]);
});

test('github-dispatch-adapter returns dry-run without fetch, gates live deploy, and dispatches when enabled', async () => {
  const payload = {
    notionPageId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    contentRevision: 2,
    title: 'Shipped Cron Worker',
    slug: 'shipped-cron-worker',
    markdown: 'Body',
  };

  const dryAdapter = createGitHubDispatchWebsiteAdapter({
    enableProductionDeploy: false,
    fetchImpl: async () => {
      throw new Error('dry-run must never call GitHub API');
    },
  });
  const dryRes = await dryAdapter.publish(payload, { dryRun: true, idempotencyKey: 'idem-dry-001' });
  assert.equal(dryRes.outcome, 'dry-run');

  const gatedRes = await dryAdapter.publish(payload, { dryRun: false, idempotencyKey: 'idem-live-001' });
  assert.equal(gatedRes.outcome, 'permanent-error');
  assert.match(gatedRes.error, /ENABLE_PRODUCTION_DEPLOY/);

  let dispatchedUrl;
  let dispatchedBody;
  const liveAdapter = createGitHubDispatchWebsiteAdapter({
    repo: 'owner/thedailydeploy',
    token: 'ghp_test_token',
    workflowFile: 'publish.yml',
    enableProductionDeploy: true,
    fetchImpl: async (url, init) => {
      dispatchedUrl = String(url);
      dispatchedBody = JSON.parse(init.body);
      return new Response(null, { status: 204 });
    },
  });
  const liveRes = await liveAdapter.publish(payload, { dryRun: false, idempotencyKey: 'idem-live-002' });
  assert.equal(liveRes.outcome, 'dispatched', 'Workflow dispatch acceptance must NEVER be treated as published');
  assert.equal(
    dispatchedUrl,
    'https://api.github.com/repos/owner/thedailydeploy/actions/workflows/publish.yml/dispatches'
  );
  assert.deepEqual(dispatchedBody, {
    ref: 'main',
    inputs: {
      dry_run: 'false',
      target: 'production',
      job_id: 'idem-live-002',
      publication_id: payload.notionPageId,
      approved_revision: '2',
      content_fingerprint: crypto.createHash('sha256').update(payload.markdown, 'utf8').digest('hex'),
    },
  });

  // Explicit staging target works while production remains disabled
  let stagingInputs;
  const stagingAdapter = createGitHubDispatchWebsiteAdapter({
    repo: 'owner/thedailydeploy',
    token: 'ghp_staging_tok',
    target: 'staging',
    enableStagingDeploy: true,
    enableProductionDeploy: false,
    fetchImpl: async (_url, init) => {
      stagingInputs = JSON.parse(init.body).inputs;
      return new Response(null, { status: 204 });
    },
  });
  const stagingRes = await stagingAdapter.publish(payload, { dryRun: false, idempotencyKey: 'idem-stg-001' });
  assert.equal(stagingRes.outcome, 'dispatched');
  assert.equal(stagingInputs.target, 'staging');
  assert.equal(stagingInputs.job_id, 'idem-stg-001');
});

test('markJobPublishing guards pre-call lock and recordVerifiedWebsitePublication issues verified receipt', async () => {
  const queries = [];
  const fakeDb = {
    async query(text, params = []) {
      queries.push({ text, params });
      return { rows: [{ id: params[0] }], rowCount: 1 };
    },
    async batch() {
      throw new Error('Must not call batch()');
    },
  };

  const locked = await markJobPublishing(fakeDb, 'job-pre-1', 'worker-z', 90);
  assert.equal(locked, true);
  assert.match(queries[0].text, /WHERE id = \$1\s+AND status = 'claimed'\s+AND lease_owner = \$2/);

  const verified = await recordVerifiedWebsitePublication(
    fakeDb,
    { id: 'job-pre-1', destination: 'daily-deploy', contentRevision: 2, approvalHash: 'hash-v' },
    'https://example.com/journal/post/',
    'receipt-v-1',
    'studio-verifier'
  );
  assert.equal(verified, true);
  assert.match(queries[1].text, /'verified'/);
  assert.match(queries[1].text, /status IN \('dispatched', 'deploying', 'verifying'\)/);
});

test('verifyDeployedWebsitePublication prevents older revision with identical title from passing', async () => {
  const newMarkdown = '## Updated Content\nRewritten body with same title.';
  const oldMarkdown = '## Old Content\nOriginal body.';
  const newHash = crypto.createHash('sha256').update(newMarkdown, 'utf8').digest('hex');
  const oldHash = crypto.createHash('sha256').update(oldMarkdown, 'utf8').digest('hex');

  // 1. Live site still serves rev 1 with old hash → must return pending
  const pendingRes = await verifyDeployedWebsitePublication(
    {
      siteUrl: 'https://deploy.example.com',
      slug: 'understanding-workers',
      contentRevision: 2,
      markdown: newMarkdown,
      expectedMediaCount: 2,
    },
    {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            version: '1.0.0',
            generatedAt: '2026-12-26T00:00:00Z',
            entries: [
              { id: 'pub-1', slug: 'understanding-workers', route: '/journal/understanding-workers/', revision: 1, contentHash: oldHash, mediaCount: 2 },
            ],
          }),
          { status: 200 }
        ),
    }
  );
  assert.equal(pendingRes.status, 'pending');
  assert.match(pendingRes.reason, /awaiting revision 2/);

  // 2. Live site serves rev 2 but different content hash → must return mismatch
  const mismatchRes = await verifyDeployedWebsitePublication(
    {
      siteUrl: 'https://deploy.example.com',
      slug: 'understanding-workers',
      contentRevision: 2,
      markdown: newMarkdown,
    },
    {
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            version: '1.0.0',
            generatedAt: '2026-12-26T00:00:00Z',
            entries: [
              { id: 'pub-1', slug: 'understanding-workers', route: '/journal/understanding-workers/', revision: 2, contentHash: oldHash, mediaCount: 2 },
            ],
          }),
          { status: 200 }
        ),
    }
  );
  assert.equal(mismatchRes.status, 'mismatch');
  assert.match(mismatchRes.reason, /Content hash mismatch/);

  // 3. Live site serves rev 2 with matching hash and HTTP 200 route → verified!
  const okRes = await verifyDeployedWebsitePublication(
    {
      siteUrl: 'https://deploy.example.com',
      slug: 'understanding-workers',
      contentRevision: 2,
      markdown: newMarkdown,
      expectedMediaCount: 2,
    },
    {
      fetchImpl: async (url) => {
        if (String(url).endsWith('/deployment-manifest.json')) {
          return new Response(
            JSON.stringify({
              version: '1.0.0',
              generatedAt: '2026-12-26T00:00:00Z',
              entries: [
                { id: 'pub-1', slug: 'understanding-workers', route: '/articles/understanding-workers/', revision: 2, contentHash: newHash, mediaCount: 2 },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response('<html><h1>Understanding Workers</h1></html>', { status: 200 });
      },
    }
  );
  assert.equal(okRes.status, 'verified');
  assert.equal(okRes.verifiedUrl, 'https://deploy.example.com/articles/understanding-workers/');
});

test('revalidateJobAgainstNotion rejects removed Due timestamp', async () => {
  const scheduledAtUtc = '2026-12-25T00:00:00.000Z';
  const approvalHash = computeApprovalHash({
    notionPageId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    contentRevision: 1,
    destination: 'daily-deploy',
    destinationAccountId: null,
    scheduledAtUtc,
    title: 'Post',
    markdown: 'Body',
    mediaIds: [],
  });
  const res = await revalidateJobAgainstNotion(
    {
      id: 'job-nodue',
      idempotencyKey: 'idem-nodue',
      notionPageId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      destination: 'daily-deploy',
      destinationAccountId: null,
      contentRevision: 1,
      approvedRevision: 1,
      approvalHash,
      approvedBy: 'admin',
      synthetic: false,
      dryRun: true,
      scheduledAtUtc,
      payload: { notionPageId: 'a', contentRevision: 1, title: 'Post', slug: 'post', markdown: 'Body' },
      mediaIds: [],
      status: 'claimed',
      attempts: 0,
      maxAttempts: 3,
      nextRetryAtUtc: null,
      leaseOwner: 'w',
      leaseExpiresAtUtc: null,
      lastError: null,
    },
    {
      env: { NODE_ENV: 'production', NOTION_TOKEN: 'secret_test_token' },
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            archived: false,
            properties: {
              Synthetic: { checkbox: false },
              'Public Approval': { checkbox: true },
              Revision: { number: 1 },
              'Approved Revision': { number: 1 },
              Status: { select: { name: 'Available to Deploy' } },
              Name: { title: [{ plain_text: 'Post' }] },
              Slug: { rich_text: [{ plain_text: 'post' }] },
              Markdown: { rich_text: [{ plain_text: 'Body' }] },
              Due: { date: null },
            },
          }),
          { status: 200 }
        ),
    }
  );
  assert.equal(res.ok, false);
  assert.match(res.reason, /Due timestamp was removed/);
});

test('linkedin-adapter keeps live publishing gated and appends canonical URL when enabled', async () => {
  const payload = {
    notionPageId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    contentRevision: 1,
    title: 'Post',
    markdown: 'Shipped automated verification today.',
    canonicalUrl: 'https://deploy.example.com/journal/post/',
  };
  const dry = createLinkedInAdapter({ enableLivePublish: false, fetchImpl: async () => { throw new Error('no fetch'); } });
  assert.equal((await dry.publish(payload, { dryRun: true, idempotencyKey: 'li-dry' })).outcome, 'dry-run');
  assert.equal((await dry.publish(payload, { dryRun: false, idempotencyKey: 'li-gate' })).outcome, 'permanent-error');

  let body;
  const live = createLinkedInAdapter({
    accessToken: 'tok',
    authorUrn: 'urn:li:person:123',
    enableLivePublish: true,
    fetchImpl: async (_url, init) => {
      body = JSON.parse(init.body);
      return new Response(null, { status: 201, headers: { 'x-restli-id': 'urn:li:share:999' } });
    },
  });
  const res = await live.publish(payload, { dryRun: false, idempotencyKey: 'li-live' });
  assert.equal(res.outcome, 'published');
  assert.match(body.commentary, /https:\/\/deploy\.example\.com\/journal\/post\//);
});

test('devto-adapter keeps live publishing gated and sets canonical_url + normalized tags', async () => {
  const payload = {
    notionPageId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    contentRevision: 1,
    title: 'Zero-Downtime Publishing',
    markdown: '## Architecture\nBody text.',
    canonicalUrl: 'https://deploy.example.com/journal/zero-downtime/',
    tags: ['Astro-JS', 'TypeScript', 'Cloudflare', 'CI/CD', 'ExtraTag'],
  };
  const dry = createDevToAdapter({ enableLivePublish: false, fetchImpl: async () => { throw new Error('no fetch'); } });
  assert.equal((await dry.publish(payload, { dryRun: true, idempotencyKey: 'dev-dry' })).outcome, 'dry-run');
  assert.equal((await dry.publish(payload, { dryRun: false, idempotencyKey: 'dev-gate' })).outcome, 'permanent-error');

  let body;
  const live = createDevToAdapter({
    apiKey: 'dev_test_key',
    enableLivePublish: true,
    fetchImpl: async (_url, init) => {
      body = JSON.parse(init.body);
      return new Response(JSON.stringify({ id: 42, url: 'https://dev.to/user/zero-downtime-42' }), { status: 201 });
    },
  });
  const res = await live.publish(payload, { dryRun: false, idempotencyKey: 'dev-live' });
  assert.equal(res.outcome, 'published');
  assert.equal(res.externalUrl, 'https://dev.to/user/zero-downtime-42');
  assert.equal(body.article.canonical_url, 'https://deploy.example.com/journal/zero-downtime/');
  assert.deepEqual(body.article.tags, ['astrojs', 'typescript', 'cloudflare', 'cicd']);
});

test('facebook and x adapters remain gated by default and enforce platform limits', async () => {
  const fb = createFacebookAdapter({ enableLivePublish: false, fetchImpl: async () => { throw new Error('no fetch'); } });
  const fbPayload = { notionPageId: 'a', contentRevision: 1, title: 'T', markdown: 'Hello FB' };
  assert.equal((await fb.publish(fbPayload, { dryRun: true, idempotencyKey: 'fb1' })).outcome, 'dry-run');
  assert.equal((await fb.publish(fbPayload, { dryRun: false, idempotencyKey: 'fb2' })).outcome, 'permanent-error');

  const x = createXAdapter({ enableLivePublish: false, fetchImpl: async () => { throw new Error('no fetch'); } });
  assert.equal(x.validate({ notionPageId: 'a', contentRevision: 1, title: 'T', markdown: 'x'.repeat(281) }).ok, false);
  assert.equal((await x.publish({ notionPageId: 'a', contentRevision: 1, title: 'T', markdown: 'Short tweet' }, { dryRun: true, idempotencyKey: 'x1' })).outcome, 'dry-run');
  assert.equal((await x.publish({ notionPageId: 'a', contentRevision: 1, title: 'T', markdown: 'Short tweet' }, { dryRun: false, idempotencyKey: 'x2' })).outcome, 'permanent-error');
});

test('sendFailureAlert no-ops safely when unconfigured and posts webhook when configured', async () => {
  const noop = await sendFailureAlert({ subject: 'Test', workerId: 'w1', errors: [{ jobId: 'j1', error: 'boom' }] });
  assert.equal(noop.sent, false);

  let sentBody;
  const sent = await sendFailureAlert(
    { subject: 'Cycle failed', workerId: 'w1', errors: [{ jobId: 'j1', error: 'boom' }], reconciledCount: 1 },
    {
      webhookUrl: 'https://hooks.example.com/alert',
      fetchImpl: async (_url, init) => {
        sentBody = JSON.parse(init.body);
        return new Response('ok', { status: 200 });
      },
    }
  );
  assert.equal(sent.sent, true);
  assert.equal(sent.channel, 'webhook');
  assert.match(sentBody.text, /Cycle failed/);
});

test('resolveAdapterForJob decrypts connected credentials, gates disabled/expired accounts, and keeps manual queues', async () => {
  const masterKey = 'super-secret-master-key-for-tests-12345';
  const encrypted = encryptCredentials({ accessToken: 'li_tok_ok', authorUrn: 'urn:li:person:abc' }, masterKey);
  const expiredEnc = encryptCredentials({ accessToken: 'li_tok_old', authorUrn: 'urn:li:person:abc' }, masterKey);

  const fakeDb = {
    async query(_text, params = []) {
      const id = params[0];
      if (id === 'acct-ok') {
        return {
          rows: [{ id, platform: 'linkedin', status: 'connected', capabilities: { liveEnabled: true }, encrypted_credentials: encrypted.ciphertext, token_expires_at: '2099-01-01T00:00:00Z' }],
          rowCount: 1,
        };
      }
      if (id === 'acct-disabled') {
        return {
          rows: [{ id, platform: 'linkedin', status: 'connected', capabilities: { liveEnabled: false }, encrypted_credentials: encrypted.ciphertext, token_expires_at: '2099-01-01T00:00:00Z' }],
          rowCount: 1,
        };
      }
      if (id === 'acct-expired') {
        return {
          rows: [{ id, platform: 'linkedin', status: 'connected', capabilities: { liveEnabled: true }, encrypted_credentials: expiredEnc.ciphertext, token_expires_at: '2020-01-01T00:00:00Z' }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
    async batch() {
      throw new Error('no batch');
    },
  };

  // Manual queue stays manual-queue
  const ig = await resolveAdapterForJob('instagram', 'acct-ok', { db: fakeDb, credentialKey: masterKey, enableSocialPublishing: true });
  assert.equal(ig.mode, 'manual-queue');

  // Expired account falls back to gated default adapter (never sends live post)
  const exp = await resolveAdapterForJob('linkedin', 'acct-expired', {
    db: fakeDb,
    credentialKey: masterKey,
    enableSocialPublishing: true,
    fetchImpl: async () => { throw new Error('must not call LinkedIn with expired token'); },
  });
  const expRes = await exp.publish({ notionPageId: 'p', contentRevision: 1, title: 'T', markdown: 'Hi' }, { dryRun: false, idempotencyKey: 'k1' });
  assert.equal(expRes.outcome, 'permanent-error');

  // Global flag off blocks live publish even for connected account
  const off = await resolveAdapterForJob('linkedin', 'acct-ok', {
    db: fakeDb,
    credentialKey: masterKey,
    enableSocialPublishing: false,
    fetchImpl: async () => { throw new Error('must not call when global flag is false'); },
  });
  const offRes = await off.publish({ notionPageId: 'p', contentRevision: 1, title: 'T', markdown: 'Hi' }, { dryRun: false, idempotencyKey: 'k2' });
  assert.equal(offRes.outcome, 'permanent-error');

  // Per-account liveEnabled=false blocks live publish even when global flag is true
  const acctOff = await resolveAdapterForJob('linkedin', 'acct-disabled', {
    db: fakeDb,
    credentialKey: masterKey,
    enableSocialPublishing: true,
    fetchImpl: async () => { throw new Error('must not call when per-account liveEnabled is false'); },
  });
  const acctOffRes = await acctOff.publish({ notionPageId: 'p', contentRevision: 1, title: 'T', markdown: 'Hi' }, { dryRun: false, idempotencyKey: 'k2b' });
  assert.equal(acctOffRes.outcome, 'permanent-error');

  // Connected + enabled decrypts and invokes provider
  const live = await resolveAdapterForJob('linkedin', 'acct-ok', {
    db: fakeDb,
    credentialKey: masterKey,
    enableSocialPublishing: true,
    fetchImpl: async () => new Response(null, { status: 201, headers: { 'x-restli-id': 'urn:li:share:555' } }),
  });
  const liveRes = await live.publish({ notionPageId: 'p', contentRevision: 1, title: 'T', markdown: 'Hi' }, { dryRun: false, idempotencyKey: 'k3' });
  assert.equal(liveRes.outcome, 'published');
  assert.equal(liveRes.externalPostId, 'urn:li:share:555');
});
