import fs from 'node:fs';
import path from 'node:path';
import type { APIRoute } from 'astro';
import { loadDeveloperIntelligenceMediaManifest } from '../../../../../lib/studio/media-studio';

export const prerender = false;

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

export const GET: APIRoute = async ({ params, url, request }) => {
  if (import.meta.env.PROD) {
    return new Response('Local private media is unavailable in production runtime', { status: 404 });
  }

  const sha = (params.sha256 || '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sha)) {
    return new Response('Invalid media hash', { status: 400 });
  }

  const isDownload = url.searchParams.get('download') === '1';
  const entries = loadDeveloperIntelligenceMediaManifest();
  const entry = entries.find((e) => e.sha256.toLowerCase() === sha);

  if (!entry) {
    // Delegate to Node Vite dev bridge when running inside workerd dev isolate
    const origin = new URL(request.url).origin;
    if (import.meta.env.DEV && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) {
      const bridgeSecret = typeof process !== 'undefined' ? process.env?.DD_DEV_BRIDGE_SECRET : undefined;
      const bridgeRes = await fetch(`${origin}/__studio/di-media-file?sha256=${sha}`, {
        headers: bridgeSecret ? { 'X-DD-Bridge-Secret': bridgeSecret } : {},
      });
      if (!bridgeRes.ok) return new Response('Media file not found locally', { status: 404 });
      const buf = await bridgeRes.arrayBuffer();
      return new Response(buf, {
        status: 200,
        headers: {
          'Content-Type': bridgeRes.headers.get('content-type') || 'application/octet-stream',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
          'X-Content-Type-Options': 'nosniff',
          ...(isDownload ? { 'Content-Disposition': `attachment; filename="${sha.slice(0, 12)}"` } : {}),
        },
      });
    }
    return new Response('Media file not found locally', { status: 404 });
  }

  if (!entry.localAvailable) {
    return new Response('Media file not found locally', { status: 404 });
  }

  const diRoot = path.resolve(process.cwd(), '..', 'DeveloperIntelligence');
  const filePath = path.resolve(diRoot, entry.file);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';
  const data = fs.readFileSync(filePath);
  const filename = path.basename(filePath);

  return new Response(data, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      'X-Content-Type-Options': 'nosniff',
      ...(isDownload ? { 'Content-Disposition': `attachment; filename="${filename}"` } : {}),
    },
  });
};
