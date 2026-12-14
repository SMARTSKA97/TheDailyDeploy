import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { syncPreviewFromNotion, loadPreviewCache } from '../src/lib/publishing/preview-sync.mjs';

test('private preview sync includes drafts and future entries, hides synthetic, and reports media placeholders', async () => {
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-preview-test-'));

  const mockClient = {
    async queryAllPublications() {
      return [
        { id: 'p-draft', created_time: '2026-12-10T10:00:00Z' },
        { id: 'p-future', created_time: '2026-12-11T10:00:00Z' },
        { id: 'p-synth', created_time: '2026-12-12T10:00:00Z' },
      ];
    },
    async mapPublicationPageToCandidate(page) {
      if (page.id === 'p-draft') {
        return {
          notionPageId: page.id,
          candidate: {
            version: '1.0.0',
            id: '11111111-1111-4111-8111-111111111111',
            revision: 1,
            slug: 'draft-story',
            title: 'Draft Story',
            markdown: 'Draft **body**.',
            developedAt: '2026-12-10T10:00:00+05:30',
            media: [],
            platform: 'Daily Deploy',
            status: 'Draft',
            publicApproval: false,
            approvedRevision: null,
            synthetic: false,
            dueAt: null,
            deployedAt: null,
            publishedAt: null,
          },
        };
      }
      if (page.id === 'p-future') {
        return {
          notionPageId: page.id,
          candidate: {
            version: '1.0.0',
            id: '22222222-2222-4222-8222-222222222222',
            revision: 1,
            slug: 'future-story',
            title: 'Future Story',
            markdown: 'Scheduled for future.',
            developedAt: '2026-12-11T10:00:00+05:30',
            media: [],
            platform: 'Daily Deploy',
            status: 'Available to Deploy',
            publicApproval: true,
            approvedRevision: 1,
            synthetic: false,
            dueAt: '2099-01-01T00:00:00Z',
            deployedAt: null,
            publishedAt: null,
          },
        };
      }
      return {
        notionPageId: page.id,
        candidate: {
          version: '1.0.0',
          id: 'synth-1',
          revision: 1,
          slug: 'synth-entry',
          title: '[SYNTHETIC] Never Show',
          markdown: 'Synthetic',
          developedAt: null,
          media: [],
          platform: null,
          status: 'Draft',
          publicApproval: false,
          approvedRevision: null,
          synthetic: true,
          dueAt: null,
          deployedAt: null,
          publishedAt: null,
        },
      };
    },
    async inspectPublicationMedia(page) {
      if (page.id === 'p-draft') {
        return [
          {
            id: 'm-local',
            status: 'Private',
            synthetic: false,
            url: '',
            alt: 'Local screenshot',
            accessibleForProd: false,
            reason: 'Media status is "Private" (must be Cleared)',
          },
        ];
      }
      return [];
    },
  };

  const result = await syncPreviewFromNotion({
    cacheDir: tmpCache,
    force: true,
    now: new Date('2026-12-13T12:00:00Z'),
    clientOverride: mockClient,
  });

  assert.equal(result.diagnostics.notionConnectivity, 'connected');
  assert.equal(result.diagnostics.counts.totalRetrieved, 3);
  assert.equal(result.diagnostics.counts.syntheticHidden, 1);
  assert.equal(result.diagnostics.counts.scheduledFuture, 1);
  assert.equal(result.diagnostics.counts.eligibleForProd, 0);
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[1].slug, 'draft-story');
  assert.equal(result.entries[1].mediaPlaceholders.length, 1);

  const cached = loadPreviewCache(tmpCache);
  assert.equal(cached.entries.length, 2);

  fs.rmSync(tmpCache, { recursive: true, force: true });
});

test('preview sync reports connectivity errors explicitly without falling back to mock content', async () => {
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-preview-err-'));

  const failingClient = {
    async queryAllPublications() {
      throw new Error('Notion API timeout');
    },
  };

  const result = await syncPreviewFromNotion({
    cacheDir: tmpCache,
    force: true,
    clientOverride: failingClient,
  });

  assert.equal(result.diagnostics.notionConnectivity, 'error');
  assert.match(result.diagnostics.error, /Notion API timeout/);
  assert.equal(result.entries.length, 0);

  fs.rmSync(tmpCache, { recursive: true, force: true });
});
