import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCandidate, validatePublicRecord } from '../src/lib/publishing/contract.mjs';
import { updateNotionRecord, approveWebsitePublication } from '../src/lib/studio/notion-writer.ts';
import { cloudflareAccessProvider } from '../src/lib/studio/auth.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VALID_CANDIDATE = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '..', 'contract', 'valid.json'), 'utf8'),
);

test('DD-08: standalone validators enforce strict schema without dynamic eval', () => {
  const generatedPath = path.resolve(__dirname, '..', 'src', 'lib', 'publishing', 'generated-validators.mjs');
  const code = fs.readFileSync(generatedPath, 'utf8');
  assert.equal(code.includes('new Function'), false, 'standalone validator must not use new Function');

  const fractionalRev = { ...VALID_CANDIDATE, revision: 1.5, approvedRevision: 1.5 };
  const res1 = validateCandidate(fractionalRev, { now: new Date('2026-01-05T00:00:00Z') });
  assert.equal(res1.valid, false);

  const extraProp = { ...VALID_CANDIDATE, unexpectedField: 'leak' };
  const res2 = validateCandidate(extraProp, { now: new Date('2026-01-05T00:00:00Z') });
  assert.equal(res2.valid, false);

  const badPublic = validatePublicRecord({ version: '1.0.0', id: 'not-a-uuid' });
  assert.equal(badPublic.valid, false);
});

test('DD-09: writer rejects invalid kind, disallowed status, and mismatched expectedRevision on approve', async () => {
  const badKind = await updateNotionRecord({
    pageId: '11111111-1111-4111-8111-111111111111',
    kind: 'unknown',
  });
  assert.equal(badKind.ok, false);
  assert.equal(badKind.statusCode, 400);

  const badStatus = await updateNotionRecord({
    pageId: '11111111-1111-4111-8111-111111111111',
    kind: 'publication',
    status: 'ArbitraryHackerStatus',
  });
  assert.equal(badStatus.ok, false);
  assert.equal(badStatus.statusCode, 400);

  const conflictApprove = await approveWebsitePublication(
    {
      pageId: '11111111-1111-4111-8111-111111111111',
      action: 'approve',
      expectedRevision: 1,
    },
    {
      env: { NOTION_TOKEN: 'test-token' },
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            id: '11111111-1111-4111-8111-111111111111',
            last_edited_time: '2026-12-15T10:00:00.000Z',
            properties: {
              Name: { title: [{ plain_text: 'Title' }] },
              Revision: { number: 2 },
              'Approved Revision': { number: 1 },
              'Public Approval': { checkbox: false },
              Status: { select: { name: 'Draft' } },
              Due: { date: { start: '2026-12-16T09:00:00+05:30' } },
            },
          }),
          { status: 200 },
        ),
    },
  );
  assert.equal(conflictApprove.ok, false);
  assert.equal(conflictApprove.statusCode, 409);
  assert.equal(conflictApprove.conflict, true);
});

test('DD-11: cloudflareAccessProvider fails closed in production when STUDIO_ADMIN_EMAIL is missing', async () => {
  const req = new Request('https://thedailydeploy.ska97homelab.uk/studio/', {
    headers: { 'Cf-Access-Jwt-Assertion': 'a.b.c' },
  });
  const session = await cloudflareAccessProvider.authenticate(req, {
    NODE_ENV: 'production',
    CF_ACCESS_TEAM_DOMAIN: 'example.cloudflareaccess.com',
    CF_ACCESS_AUD: 'aud-123',
  });
  assert.equal(session.authenticated, false);
  assert.match(session.reason || '', /STUDIO_ADMIN_EMAIL/);
});
