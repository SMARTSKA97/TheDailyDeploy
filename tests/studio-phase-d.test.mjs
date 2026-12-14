import test from 'node:test';
import assert from 'node:assert/strict';
import { approveWebsitePublication, toSafeCsvCell } from '../src/lib/studio/notion-writer.ts';
import { extractStorySelectionScore, sortPlatformVariants } from '../src/lib/studio/story-helpers.ts';

const PAGE_UUID = '22222222-2222-4222-8222-222222222222';

test('approveWebsitePublication rejects synthetic or unscheduled candidates', async () => {
  const synthMock = async () =>
    new Response(
      JSON.stringify({
        id: PAGE_UUID,
        last_edited_time: '2026-12-14T10:00:00Z',
        properties: {
          Name: { title: [{ plain_text: 'Synthetic' }] },
          Slug: { rich_text: [{ plain_text: 'synth-slug' }] },
          Markdown: { rich_text: [{ plain_text: 'Body' }] },
          Developed: { date: { start: '2026-12-13T10:00:00+05:30' } },
          Due: { date: { start: '2026-12-15T10:00:00+05:30' } },
          Revision: { number: 1 },
          Synthetic: { checkbox: true },
        },
      }),
      { status: 200 },
    );

  const synthRes = await approveWebsitePublication(
    { pageId: PAGE_UUID, action: 'approve' },
    { env: { NOTION_TOKEN: 'test-token' }, fetchImpl: synthMock },
  );
  assert.equal(synthRes.ok, false);
  assert.equal(synthRes.statusCode, 400);
  assert.match(synthRes.error || '', /synthetic/i);
});

test('approveWebsitePublication sets Public Approval, Approved Revision, and Available to Deploy', async () => {
  let patchedProps = null;
  const mockFetch = async (_url, init) => {
    if (init.method === 'PATCH') {
      patchedProps = JSON.parse(init.body).properties;
      return new Response(JSON.stringify({ id: PAGE_UUID }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        id: PAGE_UUID,
        last_edited_time: '2026-12-14T10:00:00Z',
        properties: {
          Name: { title: [{ plain_text: 'Valid Story' }] },
          Slug: { rich_text: [{ plain_text: 'valid-story' }] },
          Markdown: { rich_text: [{ plain_text: 'Valid **content**.' }] },
          Developed: { date: { start: '2026-12-13T10:00:00+05:30' } },
          Due: { date: { start: '2026-12-15T09:00:00+05:30' } },
          Revision: { number: 2 },
          'Approved Revision': { number: patchedProps ? patchedProps['Approved Revision'].number : null },
          'Public Approval': { checkbox: patchedProps ? patchedProps['Public Approval'].checkbox : false },
          Status: { select: { name: patchedProps ? patchedProps['Status'].select.name : 'Needs Review' } },
          Synthetic: { checkbox: false },
        },
      }),
      { status: 200 },
    );
  };

  const res = await approveWebsitePublication(
    { pageId: PAGE_UUID, action: 'approve' },
    { env: { NOTION_TOKEN: 'test-token' }, fetchImpl: mockFetch },
  );
  assert.equal(res.ok, true);
  assert.equal(res.page?.publicApproval, true);
  assert.equal(res.page?.approvedRevision, 2);
  assert.equal(res.page?.status, 'Available to Deploy');
});

test('approveWebsitePublication archive clears approval and sets Archived', async () => {
  let patchedProps = null;
  const mockFetch = async (_url, init) => {
    if (init.method === 'PATCH') {
      patchedProps = JSON.parse(init.body).properties;
      return new Response(JSON.stringify({ id: PAGE_UUID }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        id: PAGE_UUID,
        last_edited_time: '2026-12-14T10:00:00Z',
        properties: {
          Name: { title: [{ plain_text: 'Retired Story' }] },
          Revision: { number: 2 },
          'Approved Revision': { number: patchedProps ? null : 2 },
          'Public Approval': { checkbox: patchedProps ? false : true },
          Status: { select: { name: patchedProps ? 'Archived' : 'Published' } },
        },
      }),
      { status: 200 },
    );
  };

  const res = await approveWebsitePublication(
    { pageId: PAGE_UUID, action: 'archive' },
    { env: { NOTION_TOKEN: 'test-token' }, fetchImpl: mockFetch },
  );
  assert.equal(res.ok, true);
  assert.equal(res.page?.publicApproval, false);
  assert.equal(res.page?.approvedRevision, null);
  assert.equal(res.page?.status, 'Archived');
});

test('toSafeCsvCell neutralizes spreadsheet formula injection', () => {
  assert.equal(toSafeCsvCell('=CMD()'), `"'=CMD()"`);
  assert.equal(toSafeCsvCell('+1+1'), `"'+1+1"`);
  assert.equal(toSafeCsvCell('@SUM(A1)'), `"'@SUM(A1)"`);
  assert.equal(toSafeCsvCell('He said "hi"'), `"He said ""hi"""`);
});

test('extractStorySelectionScore and sortPlatformVariants order publications properly', () => {
  assert.equal(extractStorySelectionScore('2026-12-14 to 2026-12-14 IST | Backlog / review | 82/100\n\nContext: x'), '82/100');
  assert.equal(extractStorySelectionScore('No score here'), null);
  const sorted = sortPlatformVariants([
    { platform: 'X' },
    { platform: 'Daily Deploy' },
    { platform: 'LinkedIn' },
  ]);
  assert.deepEqual(sorted.map((s) => s.platform), ['Daily Deploy', 'LinkedIn', 'X']);
});
