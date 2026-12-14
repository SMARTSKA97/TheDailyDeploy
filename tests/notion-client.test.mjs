import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NotionPublisherClient } from '../src/lib/publishing/notion-client.mjs';
import { createEmptyManifest, upsertPublishedEntry } from '../src/lib/publishing/manifest.mjs';

function makeRichText(text) {
  return { type: 'rich_text', rich_text: [{ plain_text: text }] };
}

test('NotionPublisherClient retries HTTP 429 and paginates queryPublicationsByStatus', async () => {
  let calls = 0;
  const mockFetch = async (url, init) => {
    calls++;
    if (calls === 1) {
      return new Response('rate limited', {
        status: 429,
        headers: { 'retry-after': '0' },
      });
    }
    const body = JSON.parse(init.body);
    if (!body.start_cursor) {
      return new Response(
        JSON.stringify({
          results: [{ id: 'p1' }],
          has_more: true,
          next_cursor: 'cursor-2',
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        results: [{ id: 'p2' }],
        has_more: false,
      }),
      { status: 200 },
    );
  };

  const client = new NotionPublisherClient({
    token: 'test-token',
    publicationsDbId: 'db-1',
    fetchImpl: mockFetch,
  });

  const rows = await client.queryPublicationsByStatus('Available to Deploy');
  assert.equal(rows.length, 2);
  assert.equal(calls, 3);
});

test('mapPublicationPageToCandidate blocks synthetic Entry and filters Private/Synthetic Media', async () => {
  const pages = {
    'entry-synth': {
      id: 'entry-synth',
      archived: false,
      properties: {
        Platform: { type: 'select', select: { name: 'Daily Deploy' } },
        Synthetic: { type: 'checkbox', checkbox: true },
      },
    },
    'media-private': {
      id: 'media-private',
      properties: {
        Status: { type: 'select', select: { name: 'Private' } },
        Synthetic: { type: 'checkbox', checkbox: false },
        'Stable ID': makeRichText('m1'),
        'Asset URL': { url: 'https://cdn.example.com/private.png' },
        Alt: makeRichText('Private'),
      },
    },
    'media-cleared': {
      id: 'media-cleared',
      properties: {
        Status: { type: 'select', select: { name: 'Cleared' } },
        Synthetic: { type: 'checkbox', checkbox: false },
        'Stable ID': makeRichText('99999999-9999-4999-8999-999999999999'),
        'Asset URL': { url: 'https://cdn.example.com/ok.png' },
        Alt: makeRichText('Public diagram'),
      },
    },
  };

  const client = new NotionPublisherClient({
    token: 'test-token',
    publicationsDbId: 'db-1',
    fetchImpl: async (url) => {
      const id = String(url).split('/').pop();
      return new Response(JSON.stringify(pages[id]), { status: 200 });
    },
  });

  const mapped = await client.mapPublicationPageToCandidate({
    id: 'pub-1',
    properties: {
      Name: { type: 'title', title: [{ plain_text: 'Test Pub' }] },
      'Stable ID': makeRichText('11111111-1111-4111-8111-111111111111'),
      Revision: { type: 'number', number: 1 },
      Slug: makeRichText('test-pub'),
      Markdown: makeRichText('Hello'),
      Developed: { type: 'date', date: { start: '2026-01-02T12:00:00+05:30' } },
      Due: { type: 'date', date: { start: '2026-01-03T12:00:00+05:30' } },
      Status: { type: 'select', select: { name: 'Available to Deploy' } },
      'Public Approval': { type: 'checkbox', checkbox: true },
      'Approved Revision': { type: 'number', number: 1 },
      Synthetic: { type: 'checkbox', checkbox: false },
      Entry: { type: 'relation', relation: [{ id: 'entry-synth' }] },
      Media: { type: 'relation', relation: [{ id: 'media-private' }, { id: 'media-cleared' }] },
    },
  });

  assert.equal(mapped.candidate.platform, null);
  assert.equal(mapped.candidate.media.length, 1);
  assert.equal(mapped.candidate.media[0].url, 'https://cdn.example.com/ok.png');
});

test('upsertPublishedEntry rejects slug collision between different Stable IDs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-slug-test-'));
  const manifest = createEmptyManifest();

  const rec1 = {
    version: '1.0.0',
    id: '11111111-1111-4111-8111-111111111111',
    revision: 1,
    slug: 'shared-slug',
    title: 'First',
    markdown: 'Body 1',
    developedAt: '2026-01-02T12:00:00+05:30',
    media: [],
  };
  const rec2 = {
    ...rec1,
    id: '22222222-2222-4222-8222-222222222222',
    title: 'Second',
  };

  upsertPublishedEntry(manifest, rec1, { status: 'Published', dataDir: tmpDir });
  assert.throws(
    () => upsertPublishedEntry(manifest, rec2, { status: 'Published', dataDir: tmpDir }),
    /Slug collision/,
  );

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
