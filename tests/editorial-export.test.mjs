import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildEditorialExportPackage } from '../src/lib/studio/editorial-export.ts';
import { readZipEntries } from '../src/lib/studio/zip-writer.ts';

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03, 0x04]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const GIF_BYTES = Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'binary');
const SVG_DIRTY = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>evil()</script><rect width="10" height="10"/></svg>';

function makeTestSnapshot() {
  return {
    stories: [
      {
        pageId: 'story-week-1',
        stableId: 'st-week-1',
        slug: 'lifeos-date-picker',
        title: 'LifeOS Date Picker Architecture',
        status: 'Draft',
        revision: 3,
        synthetic: false,
        developedAt: '2026-12-15T10:00:00+05:30',
        markdown: 'Deep dive on ControlValueAccessor and di-diagram-topic.',
        mediaIds: ['media-notion-png', 'media-missing'],
        notionAttachments: [
          {
            property: 'Attachment',
            name: 'story-gif.gif',
            kind: 'file',
            url: 'https://prod-files-secure.s3.us-west-2.amazonaws.com/abc/story-gif.gif?X-Amz-Signature=secret123',
            expiryTime: '2026-12-17T12:00:00Z',
          },
        ],
      },
      {
        pageId: 'story-other-week',
        stableId: 'st-other-1',
        slug: 'older-story',
        title: 'Older Week Story',
        status: 'Published',
        revision: 1,
        synthetic: false,
        developedAt: '2026-11-10T10:00:00+05:30',
        markdown: 'Older content.',
        mediaIds: ['media-jpeg'],
        notionAttachments: [],
      },
      {
        pageId: 'story-synthetic',
        stableId: 'st-syn-1',
        slug: 'synthetic-story',
        title: 'Synthetic Story',
        status: 'Draft',
        revision: 1,
        synthetic: true,
        developedAt: '2026-12-15T10:00:00+05:30',
        markdown: 'Must never be exported.',
        mediaIds: [],
        notionAttachments: [],
      },
    ],
    calendar: [
      {
        pageId: 'cal-1',
        stableId: 'cal-st-1',
        platform: 'LinkedIn',
        status: 'Scheduled',
        title: 'LinkedIn Draft',
        dueAt: '2026-12-16T09:00:00+05:30',
        markdown: 'LinkedIn post body',
        storyIds: ['story-week-1'],
        mediaIds: [],
      },
      {
        pageId: 'cal-old',
        stableId: 'cal-st-old',
        platform: 'X',
        status: 'Published',
        title: 'Old X Draft',
        dueAt: '2026-11-11T09:00:00+05:30',
        markdown: 'Old X post body',
        storyIds: ['story-other-week'],
        mediaIds: [],
      },
    ],
    publications: [
      {
        pageId: 'pub-1',
        stableId: 'pub-st-1',
        slug: 'lifeos-date-picker',
        title: 'LifeOS Date Picker Architecture',
        status: 'Draft',
        revision: 3,
        approvedRevision: null,
        publicApproval: false,
        dueAt: '2026-12-17T09:00:00+05:30',
        markdown: 'Website draft',
        storyIds: ['story-week-1'],
        mediaIds: [],
      },
    ],
    media: [
      {
        pageId: 'media-notion-png',
        stableId: 'm-notion-png',
        title: 'Date Picker Flow Diagram',
        alt: 'Two-way binding diagram for ControlValueAccessor',
        caption: 'Figure 1: Parent-to-picker flow',
        credit: 'Subhrajit Karmakar',
        state: 'Private',
        status: 'Private',
        synthetic: false,
        storyIds: ['story-week-1'],
        assetUrl: null,
        notionAttachments: [
          {
            property: 'File',
            name: 'flow.png',
            kind: 'file',
            url: 'https://prod-files-secure.s3.us-west-2.amazonaws.com/abc/flow.png?X-Amz-Signature=topsecret',
            expiryTime: '2026-12-17T12:00:00Z',
          },
        ],
      },
      {
        pageId: 'media-jpeg',
        stableId: 'm-jpeg',
        title: 'Old JPEG',
        alt: 'Old screenshot',
        caption: 'Old caption',
        credit: 'Author',
        state: 'Cleared',
        status: 'Cleared',
        synthetic: false,
        storyIds: ['story-other-week'],
        assetUrl: 'https://cdn.thedailydeploy.com/old.jpg',
        notionAttachments: [],
      },
      {
        pageId: 'media-missing',
        stableId: 'm-missing',
        title: 'Broken Attachment',
        alt: 'Missing asset',
        caption: '',
        credit: '',
        state: 'Private',
        status: 'Private',
        synthetic: false,
        storyIds: ['story-week-1'],
        assetUrl: null,
        notionAttachments: [],
      },
    ],
  };
}

test('Editorial ZIP export resolves Notion private attachments + DI manifest, strips signed URLs, and scopes week/story/all', async () => {
  const tmpDi = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-di-export-'));
  const voiceDir = path.join(tmpDi, 'editorial-media', 'voice');
  fs.mkdirSync(voiceDir, { recursive: true });
  const svgFile = path.join(voiceDir, 'diagram.svg');
  fs.writeFileSync(svgFile, SVG_DIRTY, 'utf8');
  const manifestPath = path.join(voiceDir, 'manifest.json');
  fs.writeFileSync(
    manifestPath,
    JSON.stringify([
      {
        topic: 'di-diagram-topic',
        file: 'editorial-media/voice/diagram.svg',
        sha256: 'di-svg-hash-1',
        credit: 'Developer Intelligence Visuals',
        alt: 'DI architecture SVG',
        state: 'Private',
        url: null,
      },
    ]),
    'utf8',
  );

  const mockFetch = async (url) => {
    if (String(url).includes('flow.png')) {
      return new Response(PNG_BYTES, { status: 200, headers: { 'content-type': 'image/png' } });
    }
    if (String(url).includes('story-gif.gif')) {
      return new Response(GIF_BYTES, { status: 200, headers: { 'content-type': 'image/gif' } });
    }
    if (String(url).includes('old.jpg')) {
      return new Response(JPEG_BYTES, { status: 200, headers: { 'content-type': 'image/jpeg' } });
    }
    return new Response('Not found', { status: 404 });
  };

  try {
    // 1. Weekly scope (2026-12-14 .. 2026-12-20)
    const weekPkg = await buildEditorialExportPackage({
      snapshot: makeTestSnapshot(),
      scope: 'week',
      weekStart: '2026-12-14',
      diManifestPath: manifestPath,
      diRoot: tmpDi,
      fetchImpl: mockFetch,
      now: new Date('2026-12-17T10:00:00+05:30'),
    });

    assert.equal(weekPkg.report.storyCount, 1);
    assert.equal(weekPkg.report.draftCount, 2);
    assert.equal(weekPkg.report.mediaCount, 3); // PNG + GIF + sanitized DI SVG
    assert.equal(weekPkg.report.missingMediaCount, 1); // media-missing explicitly reported

    const entries = readZipEntries(weekPkg.zipBuffer);
    const byName = new Map(entries.map((e) => [e.name, e.data]));
    assert.ok(byName.has('MEDIA_MANIFEST.json'));
    assert.ok(byName.has('STORIES.json'));
    assert.ok(byName.has('DRAFTS.json'));
    assert.ok(byName.has('EXPORT_REPORT.json'));

    const manifestJson = JSON.parse(byName.get('MEDIA_MANIFEST.json').toString('utf8'));
    assert.equal(manifestJson.length, 3);

    for (const item of manifestJson) {
      const bin = byName.get(item.zipPath);
      assert.ok(bin && bin.byteLength > 0, `ZIP must contain nonempty media file at ${item.zipPath}`);
      if (item.mimeType === 'image/svg+xml') {
        const svgText = bin.toString('utf8');
        assert.equal(svgText.includes('<script'), false);
        assert.equal(svgText.includes('onload='), false);
      }
    }

    const pngRecord = manifestJson.find((m) => m.id === 'm-notion-png');
    assert.equal(pngRecord.caption, 'Figure 1: Parent-to-picker flow');
    assert.equal(pngRecord.alt, 'Two-way binding diagram for ControlValueAccessor');
    assert.equal(pngRecord.provenance.credit, 'Subhrajit Karmakar');
    assert.equal(pngRecord.provenance.redactedSignedUrl, true);
    assert.deepEqual(pngRecord.storyIds, ['story-week-1']);

    // Never expose temporary signed URLs anywhere in manifests
    const allJsonText = [
      byName.get('MEDIA_MANIFEST.json').toString('utf8'),
      byName.get('STORIES.json').toString('utf8'),
      byName.get('DRAFTS.json').toString('utf8'),
      byName.get('EXPORT_REPORT.json').toString('utf8'),
    ].join('\n');
    assert.equal(allJsonText.includes('X-Amz-Signature'), false);
    assert.equal(allJsonText.includes('prod-files-secure'), false);

    // 2. Individual story scope
    const storyPkg = await buildEditorialExportPackage({
      snapshot: makeTestSnapshot(),
      scope: 'story',
      storyId: 'older-story',
      diManifestPath: manifestPath,
      diRoot: tmpDi,
      fetchImpl: mockFetch,
    });
    assert.equal(storyPkg.report.storyCount, 1);
    assert.equal(storyPkg.report.mediaCount, 1);
    assert.equal(storyPkg.report.mediaManifest[0].mimeType, 'image/jpeg');

    // 3. Full reserve scope (excludes synthetic!)
    const allPkg = await buildEditorialExportPackage({
      snapshot: makeTestSnapshot(),
      scope: 'all',
      diManifestPath: manifestPath,
      diRoot: tmpDi,
      fetchImpl: mockFetch,
    });
    assert.equal(allPkg.report.storyCount, 2); // story-week-1 + story-other-week (story-synthetic excluded)
    assert.equal(allPkg.report.mediaCount, 4); // PNG + GIF + SVG + JPEG
  } finally {
    fs.rmSync(tmpDi, { recursive: true, force: true });
  }
});
