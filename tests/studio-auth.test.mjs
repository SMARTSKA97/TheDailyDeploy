import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authenticateStudioRequest,
  createLocalDevSessionCookie,
  validateCsrf,
} from '../src/lib/studio/auth.ts';

test('unauthenticated Studio request is denied by default', async () => {
  const req = new Request('http://127.0.0.1:4321/studio/');
  const session = await authenticateStudioRequest(req, { STUDIO_LOCAL_DEV: 'true' });
  assert.equal(session.authenticated, false);
});

test('local dev session works on 127.0.0.1 when STUDIO_LOCAL_DEV=true and fails on alternate host or production', async () => {
  const { sessionValue, csrfToken } = createLocalDevSessionCookie('local-admin@localhost');

  const okReq = new Request('http://127.0.0.1:4321/studio/', {
    headers: { cookie: `dd_studio_session=${encodeURIComponent(sessionValue)}` },
  });
  const okSession = await authenticateStudioRequest(okReq, { STUDIO_LOCAL_DEV: 'true' });
  assert.equal(okSession.authenticated, true);
  assert.equal(okSession.csrfToken, csrfToken);

  const altHostReq = new Request('https://evil.example.com/studio/', {
    headers: { cookie: `dd_studio_session=${encodeURIComponent(sessionValue)}` },
  });
  const altSession = await authenticateStudioRequest(altHostReq, { STUDIO_LOCAL_DEV: 'true' });
  assert.equal(altSession.authenticated, false);

  const prodSession = await authenticateStudioRequest(okReq, {
    NODE_ENV: 'production',
    STUDIO_LOCAL_DEV: 'true',
  });
  assert.equal(prodSession.authenticated, false);
});

test('STUDIO_ALLOWED_HOSTS rejects alternate preview hostnames', async () => {
  const req = new Request('https://pr-99.thedailydeploy.pages.dev/studio/');
  const session = await authenticateStudioRequest(req, {
    STUDIO_ALLOWED_HOSTS: 'thedailydeploy.com',
  });
  assert.equal(session.authenticated, false);
  assert.match(session.reason || '', /STUDIO_ALLOWED_HOSTS/);
});

test('validateCsrf blocks missing/invalid CSRF and cross-origin POSTs', () => {
  const session = {
    authenticated: true,
    provider: 'local-dev',
    email: 'local-admin@localhost',
    csrfToken: 'tok-123',
  };

  const missingCsrf = new Request('http://127.0.0.1:4321/api/studio/refresh', { method: 'POST' });
  assert.equal(validateCsrf(missingCsrf, session).ok, false);

  const crossOrigin = new Request('http://127.0.0.1:4321/api/studio/refresh', {
    method: 'POST',
    headers: {
      origin: 'https://evil.example.com',
      'x-studio-csrf': 'tok-123',
    },
  });
  assert.equal(validateCsrf(crossOrigin, session).ok, false);

  const validPost = new Request('http://127.0.0.1:4321/api/studio/refresh', {
    method: 'POST',
    headers: {
      origin: 'http://127.0.0.1:4321',
      'x-studio-csrf': 'tok-123',
    },
  });
  assert.equal(validateCsrf(validPost, session).ok, true);
});
