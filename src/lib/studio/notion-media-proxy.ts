import { resolveNotionCredentials } from '../publishing/notion-credentials.mjs';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const EXPIRY_MARGIN_MS = 60_000;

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
 * Resolves the first Notion `file` or `image` block attachment URL on a Media Library page,
 * refreshing automatically when the signed URL is expired or near expiry.
 * Never returns the signed URL to the browser; streams the asset bytes server-side.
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
      return {
        ok: true,
        statusCode: 200,
        contentType: bridgeRes.headers.get('content-type') || 'application/octet-stream',
        data: buf,
        filename: `${pageId.slice(0, 8)}.png`,
      };
    }
    return { ok: false, statusCode: 500, error: creds.diagnosticError || 'NOTION_TOKEN is not configured' };
  }

  let cached = attachmentUrlCache.get(pageId);
  let refreshed = false;

  if (!cached || isExpiringUrlStale(cached.expiryTime, now)) {
    const blocksRes = await fetchImpl(`${NOTION_API_BASE}/blocks/${pageId}/children?page_size=20`, {
      method: 'GET',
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
      (b) => (b.type === 'file' || b.type === 'image') && (b[b.type]?.file?.url || b[b.type]?.external?.url),
    );
    if (!mediaBlock) {
      return { ok: false, statusCode: 404, error: 'No Notion file or image attachment found on this page' };
    }
    const fileObj = mediaBlock[mediaBlock.type]?.file || mediaBlock[mediaBlock.type]?.external;
    const rawUrl = fileObj?.url;
    if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.startsWith('https://')) {
      return { ok: false, statusCode: 400, error: 'Attachment URL is missing or non-HTTPS' };
    }
    cached = {
      url: rawUrl,
      expiryTime: fileObj?.expiry_time || null,
      fetchedAt: now.getTime(),
    };
    attachmentUrlCache.set(pageId, cached);
    refreshed = true;
  }

  // Fetch the signed attachment bytes server-side (retry once if Notion S3 returns 403/410)
  let fileRes = await fetchImpl(cached.url, { method: 'GET' });
  if ((fileRes.status === 403 || fileRes.status === 410) && !refreshed) {
    attachmentUrlCache.delete(pageId);
    return fetchNotionPageAttachment(pageId, options);
  }
  if (!fileRes.ok) {
    return { ok: false, statusCode: 502, error: `Failed to fetch Notion attachment (${fileRes.status})` };
  }

  const contentType = fileRes.headers.get('content-type') || 'application/octet-stream';
  const data = new Uint8Array(await fileRes.arrayBuffer());
  const ext = contentType.includes('png') ? 'png' : contentType.includes('svg') ? 'svg' : contentType.includes('gif') ? 'gif' : 'bin';

  return {
    ok: true,
    statusCode: 200,
    contentType,
    data,
    filename: `${pageId.slice(0, 8)}.${ext}`,
    refreshed,
  };
}
