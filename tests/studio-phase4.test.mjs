import test from 'node:test';
import assert from 'node:assert/strict';
import { isExpiringUrlStale, isTrustedNotionStorageUrl, fetchNotionPageAttachment } from '../src/lib/studio/notion-media-proxy.ts';
import { buildZipArchive } from '../src/lib/studio/zip.ts';

const MEDIA_PAGE_ID = '33333333-3333-4333-8333-333333333333';

test('isExpiringUrlStale detects expired or near-expired Notion signed URLs', () => {
  const now = new Date('2026-12-15T16:00:00Z');
  assert.equal(isExpiringUrlStale('2026-12-15T15:59:00Z', now), true);
  assert.equal(isExpiringUrlStale('2026-12-15T16:00:30Z', now), true); // within 60s margin
  assert.equal(isExpiringUrlStale('2026-12-15T16:30:00Z', now), false);
  assert.equal(isExpiringUrlStale('invalid-date', now), true);
  assert.equal(isExpiringUrlStale(null, now), false);
});

test('fetchNotionPageAttachment refreshes expired Notion S3 URL and streams bytes without exposing URL', async () => {
  let blockQueries = 0;
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('/blocks/')) {
      blockQueries++;
      return new Response(
        JSON.stringify({
          results: [
            {
              type: 'file',
              file: {
                file: {
                  url: `https://prod-files-secure.s3.us-west-2.amazonaws.com/signed-${blockQueries}.png?X-Amz-Signature=secret`,
                  expiry_time: blockQueries === 1 ? '2026-12-15T16:10:00Z' : '2026-12-15T17:10:00Z',
                },
              },
            },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response(pngBytes, {
      status: 200,
      headers: { 'content-type': 'image/png' },
    });
  };

  // Call 1 at 16:00:00Z -> caches signed-1 (expires 16:10:00Z)
  const res1 = await fetchNotionPageAttachment(MEDIA_PAGE_ID, {
    env: { NOTION_TOKEN: 'test-token' },
    fetchImpl: mockFetch,
    now: new Date('2026-12-15T16:00:00Z'),
  });
  assert.equal(res1.ok, true);
  assert.equal(res1.statusCode, 200);
  assert.equal(res1.data?.byteLength, 8);
  assert.equal('url' in res1, false); // never exposes signed S3 URL

  // Call 2 at 16:09:30Z (within 60s margin) -> automatically refreshes to signed-2
  const res2 = await fetchNotionPageAttachment(MEDIA_PAGE_ID, {
    env: { NOTION_TOKEN: 'test-token' },
    fetchImpl: mockFetch,
    now: new Date('2026-12-15T16:09:30Z'),
  });
  assert.equal(res2.ok, true);
  assert.equal(res2.refreshed, true);
  assert.equal(blockQueries, 2);
});

test('isTrustedNotionStorageUrl and buildZipArchive enforce security and valid PKZIP structure', () => {
  assert.equal(isTrustedNotionStorageUrl('https://prod-files-secure.s3.us-west-2.amazonaws.com/a.png'), true);
  assert.equal(isTrustedNotionStorageUrl('http://prod-files-secure.s3.us-west-2.amazonaws.com/a.png'), false);
  assert.equal(isTrustedNotionStorageUrl('https://evil.example.com/a.png'), false);

  const zip = buildZipArchive([
    { name: 'manifest.json', data: '{"ok":true}\n' },
    { name: 'social/linkedin/post.md', data: '# Hello\n' },
  ]);
  // Verify PK\x03\x04 local header and PK\x05\x06 EOCD signature
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
  assert.equal(zip[2], 0x03);
  assert.equal(zip[3], 0x04);
  const eocdOffset = zip.length - 22;
  assert.equal(zip[eocdOffset], 0x50);
  assert.equal(zip[eocdOffset + 1], 0x4b);
  assert.equal(zip[eocdOffset + 2], 0x05);
  assert.equal(zip[eocdOffset + 3], 0x06);
});
