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
  const scheduledAtUtc = '2026-12-25T04:30:00.000Z';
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
  const dry = await executePublicationJob(makeValidJob({ destination: 'x' }), getPlatformAdapter('x'), {
    globalPause: false,
    workerId: 'w1',
  });
  assert.equal(dry.job.status, 'published');
  assert.equal(dry.receipt?.outcome, 'dry-run');

  const ig = await executePublicationJob(
    makeValidJob({ destination: 'instagram' }),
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
  const rec = await executePublicationJob(makeValidJob({ destination: 'linkedin' }), ambiguousAdapter, {
    globalPause: false,
    workerId: 'w1',
  });
  assert.equal(rec.job.status, 'reconciling');
  assert.equal(rec.receipt, undefined);

  assert.equal(computeRetryBackoffMs(1, 1000), 1000);
  assert.equal(computeRetryBackoffMs(3, 1000), 4000);
  assert.ok(formatKolkataTime('2026-12-25T04:30:00Z').includes('10:00'));
  assert.equal(listPlatformCapabilities().length, 9);
});
