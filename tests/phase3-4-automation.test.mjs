import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createEmptyManifest,
  saveManifest,
  writeDeployReceipt,
  loadManifest,
  loadRunLedger,
} from '../src/lib/publishing/manifest.mjs';
import { reconcileDeployments } from '../scripts/reconcile-deployments.mjs';
import { toggleProjectVisibility } from '../src/lib/studio/notion-writer.ts';

test('Phase 3: reconcileDeployments confirms verified entries and marks stale unverified entries Failed', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-reconcile-'));
  try {
    const manifest = createEmptyManifest();
    manifest.entries['id-verified'] = {
      id: 'id-verified',
      revision: 1,
      slug: 'verified-slug',
      title: 'Verified Entry',
      status: 'Deploying',
      contentHash: 'abc',
      claimedAt: '2026-12-15T10:00:00Z',
      deployedAt: null,
      publishedAt: null,
      notionPageId: null,
      media: [],
    };
    manifest.entries['id-stale'] = {
      id: 'id-stale',
      revision: 1,
      slug: 'stale-slug',
      title: 'Stale Entry',
      status: 'Deploying',
      contentHash: 'def',
      claimedAt: '2026-12-15T08:00:00Z',
      deployedAt: null,
      publishedAt: null,
      notionPageId: null,
      media: [],
    };
    saveManifest(manifest, dataDir);
    writeDeployReceipt(
      {
        url: 'https://thedailydeploy.com',
        verifiedAt: '2026-12-15T10:05:00Z',
        verifiedEntries: [{ id: 'id-verified', revision: 1, slug: 'verified-slug', contentHash: 'abc' }],
        verifiedUnpublished: [],
      },
      dataDir,
    );

    const res = await reconcileDeployments({
      dataDir,
      now: new Date('2026-12-15T10:15:00Z'),
      staleMinutes: 30,
      markStaleFailed: true,
    });

    assert.equal(res.confirmedCount, 1);
    assert.equal(res.failedCount, 1);
    assert.equal(res.pendingCount, 0);

    const updated = loadManifest(dataDir);
    assert.equal(updated.entries['id-verified'].status, 'Published');
    assert.equal(updated.entries['id-stale'].status, 'Failed');

    const ledger = loadRunLedger(dataDir);
    assert.equal(ledger.runs.length, 1);
    assert.equal(ledger.runs[0].status, 'reconciled');
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Phase 4: toggleProjectVisibility updates Public Approval with conflict detection', async () => {
  const conflict = await toggleProjectVisibility(
    {
      pageId: '11111111-1111-4111-8111-111111111111',
      publicApproval: true,
      expectedLastEdited: '2026-12-15T09:00:00.000Z',
    },
    {
      env: { NOTION_TOKEN: 'test-token' },
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            id: '11111111-1111-4111-8111-111111111111',
            last_edited_time: '2026-12-15T10:00:00.000Z',
            properties: { Name: { title: [{ plain_text: 'Zenigma' }] }, 'Public Approval': { checkbox: false } },
          }),
          { status: 200 },
        ),
    },
  );
  assert.equal(conflict.ok, false);
  assert.equal(conflict.statusCode, 409);

  let callCount = 0;
  const ok = await toggleProjectVisibility(
    {
      pageId: '11111111-1111-4111-8111-111111111111',
      publicApproval: true,
      expectedLastEdited: '2026-12-15T10:00:00.000Z',
    },
    {
      env: { NOTION_TOKEN: 'test-token' },
      fetchImpl: async () => {
        callCount++;
        return new Response(
          JSON.stringify({
            id: '11111111-1111-4111-8111-111111111111',
            last_edited_time: callCount === 1 ? '2026-12-15T10:00:00.000Z' : '2026-12-15T10:01:00.000Z',
            properties: {
              Name: { title: [{ plain_text: 'Zenigma' }] },
              'Public Approval': { checkbox: callCount >= 2 },
            },
          }),
          { status: 200 },
        );
      },
    },
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.page?.publicApproval, true);
});
