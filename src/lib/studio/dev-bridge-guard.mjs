import crypto from 'node:crypto';

export const MAX_BRIDGE_BODY_BYTES = 256 * 1024;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function isLoopbackHostHeader(hostHeader) {
  if (!hostHeader || typeof hostHeader !== 'string') return false;
  const trimmed = hostHeader.trim().toLowerCase();
  if (!trimmed) return false;
  if (trimmed.startsWith('[')) {
    const endIdx = trimmed.indexOf(']');
    if (endIdx === -1) return false;
    const host = trimmed.slice(0, endIdx + 1);
    return LOOPBACK_HOSTS.has(host);
  }
  const host = trimmed.split(':')[0];
  return LOOPBACK_HOSTS.has(host);
}

export function isLoopbackOriginHeader(originHeader) {
  if (!originHeader || typeof originHeader !== 'string') return true;
  try {
    const parsed = new URL(originHeader);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function verifyBridgeSecret(providedSecret, expectedSecret) {
  if (!expectedSecret || typeof expectedSecret !== 'string') return false;
  if (!providedSecret || typeof providedSecret !== 'string') return false;
  const a = Buffer.from(providedSecret, 'utf8');
  const b = Buffer.from(expectedSecret, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Guards dev-only Vite middleware endpoints against non-loopback hosts, cross-origin requests,
 * and unauthenticated callers.
 */
export function authorizeBridgeRequest(req, expectedSecret, { requireSecret = true } = {}) {
  const headers = req?.headers || {};
  const host = headers.host || headers.Host;
  if (!isLoopbackHostHeader(host)) {
    return { ok: false, statusCode: 403, error: 'Forbidden: non-loopback Host header' };
  }
  const origin = headers.origin || headers.Origin;
  if (origin && !isLoopbackOriginHeader(origin)) {
    return { ok: false, statusCode: 403, error: 'Forbidden: cross-origin request rejected' };
  }
  const referer = headers.referer || headers.Referer;
  if (referer && !isLoopbackOriginHeader(referer)) {
    return { ok: false, statusCode: 403, error: 'Forbidden: cross-origin referer rejected' };
  }
  if (requireSecret) {
    const provided = headers['x-dd-bridge-secret'] || headers['X-DD-Bridge-Secret'];
    if (!verifyBridgeSecret(provided, expectedSecret)) {
      return { ok: false, statusCode: 401, error: 'Unauthorized: invalid dev bridge secret' };
    }
  }
  return { ok: true, statusCode: 200 };
}

export async function readBoundedJsonBody(req, maxBytes = MAX_BRIDGE_BODY_BYTES) {
  const chunks = [];
  let total = 0;
  for await (const c of req) {
    const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
    total += buf.byteLength;
    if (total > maxBytes) {
      const err = new Error('Payload too large');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8') || '{}';
  return JSON.parse(raw);
}
