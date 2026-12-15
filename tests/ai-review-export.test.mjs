import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeForAiExport,
  buildStoryExportBundle,
  buildAiReviewClipboardText,
  createBaseAiZipFiles,
} from '../src/lib/studio/ai-review-export.ts';
import { buildZipArchive } from '../src/lib/studio/zip.ts';

test('sanitizeForAiExport redacts temporary Notion S3 URLs, tokens, and local Windows paths', () => {
  const dirty =
    'See https://prod-files-secure.s3.us-west-2.amazonaws.com/a/b.png?X-Amz-Signature=abc and ntn_12345678901234567890 at C:\\Users\\Admin\\secret.txt';
  const clean = sanitizeForAiExport(dirty);
  assert.equal(clean.includes('prod-files-secure.s3'), false);
  assert.equal(clean.includes('ntn_1234567890'), false);
  assert.equal(clean.includes('C:\\Users\\'), false);
  assert.ok(clean.includes('[redacted-temporary-notion-url]'));
  assert.ok(clean.includes('[redacted-token]'));
  assert.ok(clean.includes('[redacted-local-path]'));
});

test('buildAiReviewClipboardText and createBaseAiZipFiles assemble complete review package', () => {
  const mockSnapshot = {
    stories: [
      {
        pageId: 'story-1',
        title: 'FinPlanner | Cache Aside',
        status: 'Draft',
        revision: 1,
        markdown: '2026-12-14 to 2026-12-14 IST | 85/100\n\nContext: Stale cache.',
        journalIds: ['j-1'],
      },
    ],
    journal: [
      {
        pageId: 'j-1',
        title: 'Commit abc123',
        developedAt: '2026-12-14',
        status: 'Confirmed',
        notes: 'All 12 unit tests passed.',
      },
    ],
    calendar: [
      {
        pageId: 'cal-1',
        storyIds: ['story-1'],
        platform: 'LinkedIn',
        title: 'LinkedIn Cache Post',
        status: 'Draft',
        revision: 1,
        dueAt: '2026-12-21T09:00:00+05:30',
        markdown: 'Full LinkedIn post body.',
        mediaIds: ['m-1'],
      },
    ],
    publications: [
      {
        pageId: 'pub-1',
        entryIds: ['cal-1'],
        title: 'Daily Deploy Cache Article',
        slug: 'cache-aside',
        status: 'Draft',
        revision: 1,
        dueAt: null,
        markdown: 'Full Daily Deploy article body.',
        mediaIds: ['m-1'],
      },
    ],
    media: [
      {
        pageId: 'm-1',
        stableId: 'm-uuid-1',
        storyIds: ['story-1'],
        title: 'Private PNG · diagram',
        alt: 'Cache flow diagram',
        status: 'Private',
      },
    ],
  };

  const bundle = buildStoryExportBundle(mockSnapshot, mockSnapshot.stories[0], []);
  assert.equal(bundle.variants.length, 2);
  assert.equal(bundle.mediaItems.length, 1);

  const clipboard = buildAiReviewClipboardText(bundle);
  assert.ok(clipboard.includes('Reusable AI Editorial Enhancement Prompt'));
  assert.ok(clipboard.includes('Daily Deploy Editorial Style Guide'));
  assert.ok(clipboard.includes('Full LinkedIn post body.'));
  assert.ok(clipboard.includes('Full Daily Deploy article body.'));
  assert.ok(clipboard.includes('All 12 unit tests passed.'));
  assert.ok(clipboard.includes('Cache flow diagram'));

  const files = createBaseAiZipFiles([bundle]);
  const names = files.map((f) => f.name);
  assert.ok(names.includes('AI_EDITORIAL_PROMPT.md'));
  assert.ok(names.includes('STYLE_GUIDE.md'));
  assert.ok(names.includes('REVIEW_PACKAGE.md'));

  const zip = buildZipArchive(files);
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
});
