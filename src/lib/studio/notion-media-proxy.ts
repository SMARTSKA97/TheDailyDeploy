import crypto from 'node:crypto';
import { resolveNotionCredentials } from '../publishing/notion-credentials.mjs';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const EXPIRY_MARGIN_MS = 60_000;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

interface CachedAttachmentRef {
  url: string;
  expiryTime: string | null;
  fetchedAt: number;
}

const attachmentUrlCache = new Map<string, CachedAttachmentRef>();

/**
 * Checks whether a Notion signed file URL is expired or within the safety margin.
 */
export function isExpiringUrlStale(
  expiryTime: string | null | undefined,
  now: Date = new Date(),
  marginMs: number = EXPIRY_MARGIN_MS,
): boolean {
  if (!expiryTime) return false;
  const expMs = Date.parse(expiryTime);
  if (Number.isNaN(expMs)) return true;
  return expMs - now.getTime() <= marginMs;
}

/**
 * Validates that a temporary Notion file URL points to a trusted Notion storage host over HTTPS.
 */
export function isTrustedNotionStorageUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host.endsWith('.amazonaws.com') ||
      host.endsWith('.notion.so') ||
      host.endsWith('.notion-static.com') ||
      host === 'notion.so'
    );
  } catch {
    return false;
  }
}

/**
 * Resolves the Notion hosted `file` block attachment on a Media Library page,
 * refreshing automatically when the signed URL is expired or near expiry.
 * Never returns the signed URL to the browser; streams verified bytes server-side.
 */
export async function fetchNotionPageAttachment(
  pageId: string,
  options: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    devOrigin?: string;
    now?: Date;
  } = {},
): Promise<{
  ok: boolean;
  statusCode: number;
  contentType?: string;
  data?: Uint8Array;
  sha256?: string;
  filename?: string;
  refreshed?: boolean;
  error?: string;
}> {
  const { env = process.env, fetchImpl = globalThis.fetch, devOrigin, now = new Date() } = options;

  if (!pageId || !/^[a-f0-9-]{32,36}$/i.test(pageId)) {
    return { ok: false, statusCode: 400, error: 'Invalid Notion pageId' };
  }

  const creds = resolveNotionCredentials({
    allowLocalVault: !(import.meta.env?.PROD === true || env.NODE_ENV === 'production'),
    env,
  });

  if (!creds.token) {
    if (import.meta.env?.DEV && devOrigin && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(devOrigin)) {
      const bridgeRes = await fetchImpl(`${devOrigin}/__studio/notion-media-file?pageId=${encodeURIComponent(pageId)}`);
      if (!bridgeRes.ok) {
        return { ok: false, statusCode: bridgeRes.status, error: 'Attachment unavailable from local bridge' };
      }
      const buf = new Uint8Array(await bridgeRes.arrayBuffer());
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      return {
        ok: true,
        statusCode: 200,
        contentType: bridgeRes.headers.get('content-type') || 'application/octet-stream',
        data: buf,
        sha256,
        filename: `${sha256}.png`,
      };
    }
    return { ok: false, statusCode: 500, error: creds.diagnosticError || 'NOTION_TOKEN is not configured' };
  }

  let cached = attachmentUrlCache.get(pageId);
  let refreshed = false;

  if (!cached || isExpiringUrlStale(cached.expiryTime, now)) {
    const blocksRes = await fetchImpl(`${NOTION_API_BASE}/blocks/${pageId}/children?page_size=20`, {
      method: 'GET',
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${creds.token}`,
        'Notion-Version': NOTION_VERSION,
      },
    });
    if (!blocksRes.ok) {
      return { ok: false, statusCode: 502, error: `Failed to inspect Notion page blocks (${blocksRes.status})` };
    }
    const blocksData = (await blocksRes.json()) as { results?: any[] };
    const mediaBlock = (blocksData.results || []).find(
      (b) => (b.type === 'file' || b.type === 'image') && b[b.type]?.file?.url,
    );
    if (!mediaBlock) {
      return { ok: false, statusCode: 404, error: 'No hosted Notion file attachment found on this page' };
    }
    const fileObj = mediaBlock[mediaBlock.type]?.file;
    const rawUrl = fileObj?.url;
    if (!rawUrl || typeof rawUrl !== 'string' || !isTrustedNotionStorageUrl(rawUrl)) {
      return { ok: false, statusCode: 400, error: 'Attachment URL is missing or not on a trusted Notion storage host' };
    }
    cached = {
      url: rawUrl,
      expiryTime: fileObj?.expiry_time || null,
      fetchedAt: now.getTime(),
    };
    attachmentUrlCache.set(pageId, cached);
    refreshed = true;
  }

  // Fetch bytes without Notion Authorization header and without following redirects
  const fileRes = await fetchImpl(cached.url, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if ((fileRes.status === 403 || fileRes.status === 410) && !refreshed) {
    attachmentUrlCache.delete(pageId);
    return fetchNotionPageAttachment(pageId, options);
  }
  if (!fileRes.ok) {
    return { ok: false, statusCode: 502, error: `Failed to fetch Notion attachment (${fileRes.status})` };
  }

  const contentType = fileRes.headers.get('content-type') || 'application/octet-stream';
  const data = new Uint8Array(await fileRes.arrayBuffer());
  if (data.byteLength === 0 || data.byteLength > MAX_ATTACHMENT_BYTES) {
    return { ok: false, statusCode: 413, error: 'Attachment size out of allowed bounds' };
  }

  // Verify PNG signature when content-type is image/png
  if (
    contentType.includes('png') &&
    !(data.byteLength >= 4 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47)
  ) {
    return { ok: false, statusCode: 422, error: 'Attachment failed PNG signature verification' };
  }

  const sha256 = crypto.createHash('sha256').update(data).digest('hex');
  const ext = contentType.includes('png') ? 'png' : contentType.includes('svg') ? 'svg' : contentType.includes('gif') ? 'gif' : 'bin';

  return {
    ok: true,
    statusCode: 200,
    contentType,
    data,
    sha256,
    filename: `${sha256}.${ext}`,
    refreshed,
  };
}
