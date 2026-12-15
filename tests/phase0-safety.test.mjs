import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { authenticateStudioRequest } from '../src/lib/studio/auth.ts';
import { authorizeBridgeRequest, readBoundedJsonBody } from '../src/lib/studio/dev-bridge-guard.mjs';
import { isPrivateOrLocalHost } from '../src/lib/publishing/contract.mjs';
import { syncMediaAssets } from '../src/lib/publishing/media-sync.mjs';
import { runSyncPipeline } from '../src/lib/publishing/sync-pipeline.mjs';
import { computeCandidateSnapshotHash } from '../src/lib/publishing/notion-client.mjs';

test('DD-11: malformed cookie percent-encoding fails closed without throwing URIError', async () => {
  const req = new Request('http://127.0.0.1:4321/studio/', {
    headers: { Cookie: 'dd_studio_session=%E0%A4%A; other=%ZZ' },
  });
  const session = await authenticateStudioRequest(req, {
    STUDIO_LOCAL_DEV: 'true',
    NODE_ENV: 'development',
  });
  assert.equal(session.authenticated, false);
});

test('DD-01: dev bridge guard rejects non-loopback host, cross-origin, and missing secret', async () => {
  const secret = 'test-launch-secret';

  const badHost = authorizeBridgeRequest(
    { headers: { host: 'evil.example:4321', 'x-dd-bridge-secret': secret } },
    secret,
  );
  assert.equal(badHost.ok, false);
  assert.equal(badHost.statusCode, 403);

  const badOrigin = authorizeBridgeRequest(
    { headers: { host: '127.0.0.1:4321', origin: 'https://attacker.example', 'x-dd-bridge-secret': secret } },
    secret,
  );
  assert.equal(badOrigin.ok, false);
  assert.equal(badOrigin.statusCode, 403);

  const missingSecret = authorizeBridgeRequest(
    { headers: { host: '127.0.0.1:4321' } },
    secret,
  );
  assert.equal(missingSecret.ok, false);
  assert.equal(missingSecret.statusCode, 401);

  const valid = authorizeBridgeRequest(
    { headers: { host: '127.0.0.1:4321', origin: 'http://127.0.0.1:4321', 'x-dd-bridge-secret': secret } },
    secret,
  );
  assert.equal(valid.ok, true);

  const oversized = Readable.from([Buffer.alloc(1024, 'a')]);
  await assert.rejects(() => readBoundedJsonBody(oversized, 128), (err) => err.statusCode === 413);
});

test('DD-06: isPrivateOrLocalHost blocks CGNAT, multicast, IPv6 link-local, and ULA', () => {
  assert.equal(isPrivateOrLocalHost('100.64.0.1'), true);
  assert.equal(isPrivateOrLocalHost('224.0.0.1'), true);
  assert.equal(isPrivateOrLocalHost('[fe80::1]'), true);
  assert.equal(isPrivateOrLocalHost('fd12:3456::1'), true);
  assert.equal(isPrivateOrLocalHost('cdn.thedailydeploy.com'), false);
});

test('DD-06: syncMediaAssets rejects spoofed PNG signature and sanitizes SVG', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-media-test-'));
  try {
    await assert.rejects(
      () =>
        syncMediaAssets(
          '11111111-1111-4111-8111-111111111111',
          [{ id: 'm1', url: 'https://cdn.example.com/fake.png', alt: 'Fake PNG' }],
          {
            mediaDir: tmpDir,
            allowedMediaHosts: ['cdn.example.com'],
            fetchImpl: async () =>
              new Response(Buffer.from('not-a-real-png-file'), {
                status: 200,
                headers: { 'content-type': 'image/png' },
              }),
          },
        ),
      /signature does not match/,
    );

    const svgRes = await syncMediaAssets(
      '11111111-1111-4111-8111-111111111111',
      [{ id: 'm2', url: 'https://cdn.example.com/diagram.svg', alt: 'Diagram' }],
      {
        mediaDir: tmpDir,
        allowedMediaHosts: ['cdn.example.com'],
        fetchImpl: async () =>
          new Response('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script><rect width="10" height="10"/></svg>', {
            status: 200,
            headers: { 'content-type': 'image/svg+xml' },
          }),
      },
    );
    const written = fs.readFileSync(path.join(tmpDir, '11111111-1111-4111-8111-111111111111', svgRes[0].filename), 'utf8');
    assert.equal(written.includes('<script'), false);
    assert.equal(written.includes('onload='), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('DD-05 & DD-07: rejected pre-claim leaves zero media in public mediaDir and detects snapshot hash drift', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-stage-test-'));
  const dataDir = path.join(tmpRoot, 'data');
  const mediaDir = path.join(tmpRoot, 'media');
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);

  const candidate = {
    version: '1.0.0',
    id: '44444444-4444-4444-8444-444444444444',
    revision: 1,
    slug: 'staged-claim-test',
    title: 'Staged Claim Test',
    markdown: '# Hello\n\nBody text here.',
    developedAt: '2026-01-01T10:00:00+05:30',
    media: [{ id: 'media-1', url: 'https://cdn.example.com/ok.png', alt: 'OK PNG' }],
    platform: 'Website',
    status: 'Available to Deploy',
    publicApproval: true,
    approvedRevision: 1,
    synthetic: false,
    dueAt: '2026-01-01T12:00:00Z',
    deployedAt: null,
    publishedAt: null,
  };

  const hashBefore = computeCandidateSnapshotHash(candidate);
  const hashModified = computeCandidateSnapshotHash({ ...candidate, markdown: '# Tampered' });
  assert.notEqual(hashBefore, hashModified);

  try {
    const fakeNotionClient = {
      async recheckAndClaim() {
        return { claimed: false, reason: 'Pre-claim recheck failed (content or linked media snapshot changed)' };
      },
    };

    const report = await runSyncPipeline({
      candidates: [{ notionPageId: 'page-123', candidate }],
      dryRun: false,
      now: new Date('2026-01-02T00:00:00Z'),
      dataDir,
      mediaDir,
      allowedMediaHosts: ['cdn.example.com'],
      notionClient: fakeNotionClient,
      fetchImpl: async () =>
        new Response(pngBytes, {
          status: 200,
          headers: { 'content-type': 'image/png' },
        }),
    });

    assert.equal(report.rejected.length, 1);
    assert.equal(fs.existsSync(path.join(mediaDir, candidate.id)), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
