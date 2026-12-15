import fs from 'node:fs';
import path from 'node:path';
import type { APIRoute } from 'astro';
import { getStudioMediaBucket } from '../../../../../lib/studio/env';

export const prerender = false;

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

export const GET: APIRoute = async ({ params }) => {
  const id = params.id || '';
  if (!/^[a-f0-9]{16}\.(png|jpg|webp|avif|gif|svg)$/i.test(id)) {
    return new Response('Invalid media ID', { status: 400 });
  }

  const ext = path.extname(id).toLowerCase();
  const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';
  const headers = {
    'Content-Type': contentType,
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
  };

  const bucket = await getStudioMediaBucket();
  if (bucket) {
    const listed = await bucket.list({ prefix: `studio-media/${id.slice(0, 16)}` });
    const match = (listed?.objects || []).find((o: any) => o.key.endsWith(ext));
    if (!match) {
      return new Response('Not Found', { status: 404 });
    }
    const obj = await bucket.get(match.key);
    if (!obj) return new Response('Not Found', { status: 404 });
    return new Response(obj.body, { status: 200, headers });
  }

  if (import.meta.env?.PROD) {
    return new Response('Durable R2 media storage is not configured', { status: 503 });
  }

  const target = path.join(process.cwd(), '.studio-media', id);
  if (!fs.existsSync(target)) {
    return new Response('Not Found', { status: 404 });
  }

  const data = fs.readFileSync(target);
  return new Response(data, { status: 200, headers });
};
