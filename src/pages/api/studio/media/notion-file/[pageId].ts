import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../../../lib/studio/env';
import { fetchNotionPageAttachment } from '../../../../../lib/studio/notion-media-proxy';

export const prerender = false;

export const GET: APIRoute = async ({ params, url, request }) => {
  const pageId = params.pageId || '';
  const runtimeEnv = await getRuntimeEnv();
  const res = await fetchNotionPageAttachment(pageId, {
    env: runtimeEnv,
    devOrigin: new URL(request.url).origin,
  });

  if (!res.ok || !res.data) {
    return new Response(res.error || 'Attachment unavailable', { status: res.statusCode });
  }

  const isDownload = url.searchParams.get('download') === '1';
  const disposition = isDownload
    ? `attachment; filename="${res.filename || 'attachment'}"`
    : 'inline';
  return new Response(res.data, {
    status: 200,
    headers: {
      'Content-Type': res.contentType || 'application/octet-stream',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': disposition,
    },
  });
};
