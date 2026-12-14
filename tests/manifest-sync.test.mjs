import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runSyncPipeline } from '../src/lib/publishing/sync-pipeline.mjs';
import {
  loadManifest,
  saveManifest,
  confirmDeployingEntries,
  loadPublishedRecords,
} from '../src/lib/publishing/manifest.mjs';

test('incremental sync, media mirroring, claim skipping, preservation, and unpublishing', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-sync-test-'));
  const dataDir = path.join(tmpRoot, 'data');
  const mediaDir = path.join(tmpRoot, 'media');

  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const mockFetch = async () =>
    new Response(pngBytes, {
      status: 200,
      headers: { 'content-type': 'image/png' },
    });

  const mockNotionClient = {
    async recheckAndClaim() {
      return { claimed: true };
    },
  };

  const candidate1 = {
    notionPageId: 'page-1',
    candidate: {
      version: '1.0.0',
      id: 'aaaa1111-1111-4111-8111-111111111111',
      revision: 1,
      slug: 'first-published-entry',
      title: 'First Published Entry',
      markdown: 'Published **content**.',
      developedAt: '2026-01-02T12:00:00+05:30',
      media: [
        {
          id: 'bbbb2222-2222-4222-8222-222222222222',
          url: 'https://cdn.example.com/diagram.png',
          alt: 'Architecture diagram',
        },
      ],
      platform: 'Daily Deploy',
      status: 'Available to Deploy',
      publicApproval: true,
      approvedRevision: 1,
      synthetic: false,
      dueAt: '2026-01-03T12:00:00+05:30',
      deployedAt: null,
      publishedAt: null,
    },
  };

  // 1. Sync first candidate
  const r1 = await runSyncPipeline({
    candidates: [candidate1],
    dryRun: false,
    now: new Date('2026-01-04T00:00:00Z'),
    dataDir,
    mediaDir,
    notionClient: mockNotionClient,
    fetchImpl: mockFetch,
  });
  assert.equal(r1.accepted.length, 1);
  assert.equal(r1.errors.length, 0);

  // Confirm deployment -> Published
  const manifestAfterClaim = loadManifest(dataDir);
  const confirmed = confirmDeployingEntries(manifestAfterClaim, new Date('2026-01-04T00:05:00Z'));
  saveManifest(manifestAfterClaim, dataDir);
  assert.equal(confirmed.length, 1);

  // 2. Re-running with same (id, revision) skips completed claim and preserves record
  const r2 = await runSyncPipeline({
    candidates: [candidate1],
    dryRun: false,
    now: new Date('2026-01-05T00:00:00Z'),
    dataDir,
    mediaDir,
    notionClient: mockNotionClient,
    fetchImpl: mockFetch,
  });
  assert.equal(r2.skipped.length, 1);
  assert.equal(loadPublishedRecords(dataDir).length, 1);

  // 3. Explicit unpublishing removes entry
  const r3 = await runSyncPipeline({
    candidates: [],
    archivedIds: ['aaaa1111-1111-4111-8111-111111111111'],
    dryRun: false,
    now: new Date('2026-01-06T00:00:00Z'),
    dataDir,
    mediaDir,
  });
  assert.deepEqual(r3.unpublished, ['aaaa1111-1111-4111-8111-111111111111']);
  assert.equal(loadPublishedRecords(dataDir).length, 0);

  fs.rmSync(tmpRoot, { recursive: true, force: true });
});
