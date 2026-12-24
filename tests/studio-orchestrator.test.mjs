import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { encryptCredentials, decryptCredentials, maskSecret } from '../src/lib/studio/credentials.ts';
import { getPlatformAdapter, listPlatformCapabilities } from '../src/lib/studio/adapters.ts';
import {
  computeApprovalHash,
  computeRetryBackoffMs,
  executePublicationJob,
  formatKolkataTime,
} from '../src/lib/studio/orchestrator.ts';

function makeValidJob(overrides = {}) {
  const payload = {
    notionPageId: '11111111-1111-1111-1111-111111111111',
    contentRevision: 2,
    title: 'Launch Notes',
    slug: 'launch-notes',
    markdown: '# Launch\n\nEverything validated.',
    mediaIds: ['media-1'],
  };
  const scheduledAtUtc = '2026-01-01T00:00:00.000Z';
  const destination = overrides.destination || 'daily-deploy';
  const approvalHash = computeApprovalHash({
    notionPageId: payload.notionPageId,
    contentRevision: payload.contentRevision,
    destination,
    scheduledAtUtc,
    title: payload.title,
    markdown: payload.markdown,
    mediaIds: payload.mediaIds,
  });
  return {
    id: crypto.randomUUID(),
    idempotencyKey: crypto.randomUUID(),
    notionPageId: payload.notionPageId,
    destination,
    contentRevision: 2,
    approvedRevision: 2,
    approvalHash,
    approvedBy: 'admin@example.org',
    synthetic: false,
    dryRun: true,
    scheduledAtUtc,
    payload,
    mediaIds: payload.mediaIds,
    status: 'scheduled',
    attempts: 0,
    maxAttempts: 3,
    nextRetryAtUtc: null,
    leaseOwner: null,
    leaseExpiresAtUtc: null,
    lastError: null,
    ...overrides,
  };
}

test('AES-256-GCM credential encryption round-trips safely and masks output', () => {
  const secret = 'super-strong-master-secret-key-12345';
  const blob = encryptCredentials({ token: 'oauth_abc123xyz' }, secret, 'v1');
  assert.equal(blob.ciphertext.includes('oauth_abc123xyz'), false);
  const dec = decryptCredentials(blob.ciphertext, secret);
  assert.equal(dec.token, 'oauth_abc123xyz');
  assert.equal(maskSecret('oauth_abc123xyz'), 'oau…xyz');
});

test('orchestrator blocks synthetic, unapproved, and materially edited records', async () => {
  const adapter = getPlatformAdapter('daily-deploy');

  const synthetic = await executePublicationJob(makeValidJob({ synthetic: true }), adapter, {
    globalPause: false,
    workerId: 'w1',
  });
  assert.equal(synthetic.job.status, 'failed');
  assert.match(synthetic.job.lastError, /Synthetic/);

  const mismatch = await executePublicationJob(makeValidJob({ approvedRevision: 1 }), adapter, {
    globalPause: false,
    workerId: 'w1',
  });
  assert.equal(mismatch.job.status, 'failed');
  assert.match(mismatch.job.lastError, /revision/i);

  const edited = makeValidJob();
  edited.payload = { ...edited.payload, markdown: '# Launch\n\nTampered after approval!' };
  const tampered = await executePublicationJob(edited, adapter, { globalPause: false, workerId: 'w1' });
  assert.equal(tampered.job.status, 'failed');
  assert.match(tampered.job.lastError, /hash mismatch/i);
});

test('orchestrator respects global pause switch and active lease lock', async () => {
  const adapter = getPlatformAdapter('linkedin');
  const paused = await executePublicationJob(makeValidJob({ destination: 'linkedin' }), adapter, {
    globalPause: true,
    workerId: 'w1',
  });
  assert.match(paused.skipped, /pause/i);
  assert.equal(paused.receipt, undefined);

  const futureLease = new Date(Date.now() + 60_000).toISOString();
  const leased = await executePublicationJob(
    makeValidJob({ destination: 'linkedin', leaseOwner: 'w-other', leaseExpiresAtUtc: futureLease }),
    adapter,
    { globalPause: false, workerId: 'w1' }
  );
  assert.match(leased.skipped, /leased/i);
});

test('orchestrator publishes dry-run receipts, routes manual queues, and reconciles ambiguous writes', async () => {
  const dry = await executePublicationJob(
    makeValidJob({
      destination: 'x',
      scheduledAtUtc: '2026-01-01T00:00:00.000Z',
      approvalHash: computeApprovalHash({
        notionPageId: '11111111-1111-1111-1111-111111111111',
        contentRevision: 2,
        destination: 'x',
        scheduledAtUtc: '2026-01-01T00:00:00.000Z',
        title: 'Launch Notes',
        markdown: '# Launch\n\nEverything validated.',
        mediaIds: ['media-1'],
      }),
    }),
    getPlatformAdapter('x'),
    { globalPause: false, workerId: 'w1' }
  );
  assert.equal(dry.job.status, 'dry-run');
  assert.equal(dry.receipt?.outcome, 'dry-run');

  const ig = await executePublicationJob(
    makeValidJob({
      destination: 'instagram',
      scheduledAtUtc: '2026-01-01T00:00:00.000Z',
      approvalHash: computeApprovalHash({
        notionPageId: '11111111-1111-1111-1111-111111111111',
        contentRevision: 2,
        destination: 'instagram',
        scheduledAtUtc: '2026-01-01T00:00:00.000Z',
        title: 'Launch Notes',
        markdown: '# Launch\n\nEverything validated.',
        mediaIds: ['media-1'],
      }),
    }),
    getPlatformAdapter('instagram'),
    { globalPause: false, workerId: 'w1' }
  );
  assert.equal(ig.job.status, 'manual-ready');
  assert.equal(ig.receipt, undefined);

  const ambiguousAdapter = {
    id: 'linkedin',
    label: 'Mock Ambiguous',
    mode: 'automated',
    validate: () => ({ ok: true }),
    publish: async () => ({ outcome: 'ambiguous', error: 'Gateway timeout' }),
    reconcile: async () => ({ state: 'unknown' }),
  };
  const rec = await executePublicationJob(
    makeValidJob({
      destination: 'linkedin',
      scheduledAtUtc: '2026-01-01T00:00:00.000Z',
      approvalHash: computeApprovalHash({
        notionPageId: '11111111-1111-1111-1111-111111111111',
        contentRevision: 2,
        destination: 'linkedin',
        scheduledAtUtc: '2026-01-01T00:00:00.000Z',
        title: 'Launch Notes',
        markdown: '# Launch\n\nEverything validated.',
        mediaIds: ['media-1'],
      }),
    }),
    ambiguousAdapter,
    { globalPause: false, workerId: 'w1' }
  );
  assert.equal(rec.job.status, 'reconciling');
  assert.equal(rec.receipt, undefined);

  assert.equal(computeRetryBackoffMs(1, 1000), 1000);
  assert.equal(computeRetryBackoffMs(3, 1000), 4000);
  assert.ok(formatKolkataTime('2026-12-25T04:30:00Z').includes('10:00'));
  assert.equal(listPlatformCapabilities().length, 9);
});

test('orchestrator enforces due-time, retry-time, media hash order, and dry-run separation', async () => {
  const { buildNotionCreatePayload, slugifyTitle } = await import('../src/lib/studio/notion-creator.ts');
  const futureDue = new Date(Date.now() + 3600_000).toISOString();
  const futurePayload = {
    notionPageId: '22222222-2222-2222-2222-222222222222',
    contentRevision: 1,
    title: 'Future Post',
    slug: 'future-post',
    markdown: '# Future',
    mediaIds: ['m1', 'm2'],
  };
  const futureBindings = [
    { id: 'm1', sha256: 'aaa' },
    { id: 'm2', sha256: 'bbb' },
  ];
  const hash = computeApprovalHash({
    notionPageId: futurePayload.notionPageId,
    contentRevision: 1,
    destination: 'daily-deploy',
    scheduledAtUtc: futureDue,
    title: futurePayload.title,
    markdown: futurePayload.markdown,
    mediaIds: futurePayload.mediaIds,
    mediaBindings: futureBindings,
  });
  const futureJob = makeValidJob({
    notionPageId: futurePayload.notionPageId,
    contentRevision: 1,
    approvedRevision: 1,
    scheduledAtUtc: futureDue,
    approvalHash: hash,
    payload: futurePayload,
    mediaIds: futurePayload.mediaIds,
    mediaBindings: futureBindings,
  });
  const deferredFuture = await executePublicationJob(futureJob, getPlatformAdapter('daily-deploy'), {
    globalPause: false,
    workerId: 'w1',
  });
  assert.match(deferredFuture.skipped, /not due/i);
  assert.equal(deferredFuture.receipt, undefined);

  const retryLater = new Date(Date.now() + 300_000).toISOString();
  const retryJob = makeValidJob({
    scheduledAtUtc: '2026-01-01T00:00:00.000Z',
    nextRetryAtUtc: retryLater,
    approvalHash: computeApprovalHash({
      notionPageId: '11111111-1111-1111-1111-111111111111',
      contentRevision: 2,
      destination: 'daily-deploy',
      scheduledAtUtc: '2026-01-01T00:00:00.000Z',
      title: 'Launch Notes',
      markdown: '# Launch\n\nEverything validated.',
      mediaIds: ['media-1'],
    }),
  });
  const deferredRetry = await executePublicationJob(retryJob, getPlatformAdapter('daily-deploy'), {
    globalPause: false,
    workerId: 'w1',
  });
  assert.match(deferredRetry.skipped, /retry backoff/i);

  // Changed media hash must invalidate approval
  const swappedHash = computeApprovalHash({
    notionPageId: futurePayload.notionPageId,
    contentRevision: 1,
    destination: 'daily-deploy',
    scheduledAtUtc: futureDue,
    title: futurePayload.title,
    markdown: futurePayload.markdown,
    mediaIds: futurePayload.mediaIds,
    mediaBindings: [
      { id: 'm1', sha256: 'CHANGED' },
      { id: 'm2', sha256: 'bbb' },
    ],
  });
  assert.notEqual(swappedHash, hash);

  // Dry-run status must never masquerade as published
  const dueDry = makeValidJob({
    destination: 'x',
    scheduledAtUtc: '2026-01-01T00:00:00.000Z',
    approvalHash: computeApprovalHash({
      notionPageId: '11111111-1111-1111-1111-111111111111',
      contentRevision: 2,
      destination: 'x',
      scheduledAtUtc: '2026-01-01T00:00:00.000Z',
      title: 'Launch Notes',
      markdown: '# Launch\n\nEverything validated.',
      mediaIds: ['media-1'],
    }),
  });
  const dryRes = await executePublicationJob(dueDry, getPlatformAdapter('x'), {
    globalPause: false,
    workerId: 'w1',
  });
  assert.equal(dryRes.job.status, 'dry-run');
  assert.equal(dryRes.receipt?.dryRun, true);

  // Manual content creation payload safety
  assert.equal(slugifyTitle('Hello World! 2027'), 'hello-world-2027');
  const created = buildNotionCreatePayload('db-123', {
    kind: 'article',
    title: 'First Manual Article',
    markdown: '## Body\n\nContent.',
  });
  assert.equal(created.ok, true);
  assert.equal(created.body.properties.Status.select.name, 'Draft');
  assert.equal(created.body.properties.Revision.number, 1);
  assert.equal(created.body.properties['Public Approval'].checkbox, false);
  assert.equal(created.body.properties.Synthetic.checkbox, false);

  const badKind = buildNotionCreatePayload('db-123', {
    kind: 'invalid',
    title: 'Bad',
    markdown: 'Body',
  });
  assert.equal(badKind.ok, false);
});

test('mermaid-pipeline keeps Mermaid native for Daily Deploy/Portfolio and requires images elsewhere', async () => {
  const { extractMermaidBlocks, prepareMarkdownForDestination } = await import(
    '../src/lib/studio/mermaid-pipeline.ts'
  );
  const md = '# Architecture\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\nDone.';
  const blocks = extractMermaidBlocks(md);
  assert.equal(blocks.length, 1);
  assert.match(blocks[0].suggestedFilename, /^mermaid-[a-f0-9]{12}\.png$/);

  const dd = prepareMarkdownForDestination(md, 'daily-deploy');
  assert.equal(dd.mode, 'native');
  assert.equal(dd.missingDiagrams.length, 0);
  assert.ok(dd.markdown.includes('```mermaid'));

  const pf = prepareMarkdownForDestination(md, 'portfolio');
  assert.equal(pf.mode, 'native');
  assert.ok(pf.markdown.includes('```mermaid'));

  // Missing image on LinkedIn must be flagged explicitly
  const liMissing = prepareMarkdownForDestination(md, 'linkedin', []);
  assert.equal(liMissing.mode, 'image');
  assert.equal(liMissing.missingDiagrams.length, 1);

  // Provided rendered asset replaces fenced Mermaid cleanly on DEV Community / LinkedIn
  const devto = prepareMarkdownForDestination(md, 'devto', [
    { sha256: blocks[0].sha256, assetUrl: 'https://assets.example.org/mermaid-diagram.png', alt: 'System flow' },
  ]);
  assert.equal(devto.missingDiagrams.length, 0);
  assert.equal(devto.markdown.includes('```mermaid'), false);
  assert.ok(devto.markdown.includes('![System flow](https://assets.example.org/mermaid-diagram.png)'));
});
