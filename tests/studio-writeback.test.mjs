import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeKolkataDateTime, updateNotionRecord } from '../src/lib/studio/notion-writer.ts';

const PAGE_UUID = '11111111-1111-4111-8111-111111111111';

test('normalizeKolkataDateTime enforces Asia/Kolkata +05:30 offset', () => {
  assert.equal(normalizeKolkataDateTime('2026-12-14T09:30'), '2026-12-14T09:30:00+05:30');
  assert.equal(normalizeKolkataDateTime('2026-12-14'), '2026-12-14T09:00:00+05:30');
  assert.equal(normalizeKolkataDateTime('2026-12-14T09:30:00Z'), '2026-12-14T09:30:00Z');
  assert.equal(normalizeKolkataDateTime(''), null);
  assert.throws(() => normalizeKolkataDateTime('not-a-date'), /Invalid date\/time/);
});

test('updateNotionRecord returns 409 Conflict when last_edited_time changed', async () => {
  const mockFetch = async () =>
    new Response(
      JSON.stringify({
        id: PAGE_UUID,
        last_edited_time: '2026-12-13T16:00:00.000Z',
        properties: {
          Name: { title: [{ plain_text: 'Story' }] },
          Revision: { number: 2 },
          'Approved Revision': { number: 2 },
          'Public Approval': { checkbox: true },
          Status: { select: { name: 'Available to Deploy' } },
          Due: { date: { start: '2026-12-14T09:00:00+05:30' } },
        },
      }),
      { status: 200 },
    );

  const res = await updateNotionRecord(
    {
      pageId: PAGE_UUID,
      kind: 'publication',
      expectedLastEdited: '2026-12-13T15:00:00.000Z',
      title: 'Updated Story',
    },
    { env: { NOTION_TOKEN: 'test-token' }, fetchImpl: mockFetch },
  );

  assert.equal(res.ok, false);
  assert.equal(res.conflict, true);
  assert.equal(res.statusCode, 409);
});

test('material edit bumps Revision, clears approval, resets Status to Draft, and verifies via read-back', async () => {
  const calls = [];
  let currentRevision = 2;
  let currentStatus = 'Available to Deploy';
  let currentApproval = true;
  let currentApprovedRev = 2;

  const mockFetch = async (url, init) => {
    calls.push({ method: init.method, url: String(url), body: init.body ? JSON.parse(init.body) : null });
    if (init.method === 'PATCH') {
      const props = JSON.parse(init.body).properties;
      currentRevision = props['Revision'].number;
      currentStatus = props['Status'].select.name;
      currentApproval = props['Public Approval'].checkbox;
      currentApprovedRev = props['Approved Revision'].number;
      return new Response(JSON.stringify({ id: PAGE_UUID }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        id: PAGE_UUID,
        last_edited_time: '2026-12-13T16:05:00.000Z',
        properties: {
          Name: { title: [{ plain_text: 'Edited Title' }] },
          Revision: { number: currentRevision },
          'Approved Revision': { number: currentApprovedRev },
          'Public Approval': { checkbox: currentApproval },
          Status: { select: { name: currentStatus } },
          Due: { date: { start: '2026-12-15T09:00:00+05:30' } },
        },
      }),
      { status: 200 },
    );
  };

  const res = await updateNotionRecord(
    {
      pageId: PAGE_UUID,
      kind: 'publication',
      expectedLastEdited: '2026-12-13T16:05:00.000Z',
      expectedRevision: 2,
      markdown: 'Updated **Markdown** body.',
    },
    { env: { NOTION_TOKEN: 'test-token' }, fetchImpl: mockFetch },
  );

  assert.equal(res.ok, true);
  assert.equal(res.page?.revision, 3);
  assert.equal(res.page?.publicApproval, false);
  assert.equal(res.page?.approvedRevision, null);
  assert.equal(res.page?.status, 'Draft');
  // Verify GET -> PATCH -> GET (read-back)
  assert.deepEqual(
    calls.map((c) => c.method),
    ['GET', 'PATCH', 'GET'],
  );
  assert.ok(calls[1].url.endsWith(PAGE_UUID));
});
