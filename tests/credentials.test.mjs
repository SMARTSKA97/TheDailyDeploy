import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveNotionCredentials, discoverPublicationsDbId } from '../src/lib/publishing/notion-credentials.mjs';

test('resolveNotionCredentials reports missing LOCALAPPDATA specifically', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-cred-nolocal-'));
  const res = resolveNotionCredentials({
    allowLocalVault: true,
    cwd: tmpDir,
    env: {},
  });
  assert.equal(res.token, null);
  if (process.platform === 'win32') {
    assert.match(res.diagnosticError, /LOCALAPPDATA/);
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('resolveNotionCredentials reports missing vault file specifically', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-cred-novault-'));
  const res = resolveNotionCredentials({
    allowLocalVault: true,
    cwd: tmpDir,
    env: { LOCALAPPDATA: tmpDir },
  });
  assert.equal(res.token, null);
  if (process.platform === 'win32') {
    assert.match(res.diagnosticError, /Local DPAPI credential vault not found/);
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('resolveNotionCredentials never loads local DPAPI vault when CI is set', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dd-cred-ci-'));
  const res = resolveNotionCredentials({
    allowLocalVault: true,
    cwd: tmpDir,
    env: { CI: 'true', LOCALAPPDATA: process.env.LOCALAPPDATA },
  });
  assert.equal(res.token, null);
  assert.equal(res.source, 'none');
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('discoverPublicationsDbId reports 401/403 API auth failure specifically', async () => {
  await assert.rejects(
    () =>
      discoverPublicationsDbId('bad-token', 'parent-1', async () =>
        new Response('unauthorized', { status: 401 }),
      ),
    /Notion API authentication failed \(401\)/,
  );
});

test('discoverPublicationsDbId finds Daily Deploy Publications across paginated children', async () => {
  let page = 0;
  const dbId = await discoverPublicationsDbId('ok-token', 'parent-1', async () => {
    page++;
    if (page === 1) {
      return new Response(
        JSON.stringify({
          results: [{ id: 'other-db', type: 'child_database', child_database: { title: 'Projects' } }],
          has_more: true,
          next_cursor: 'c2',
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        results: [
          {
            id: 'daily-db-uuid',
            type: 'child_database',
            child_database: { title: 'Daily Deploy Publications' },
          },
        ],
        has_more: false,
      }),
      { status: 200 },
    );
  });
  assert.equal(dbId, 'daily-db-uuid');
});
