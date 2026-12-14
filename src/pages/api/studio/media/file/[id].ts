import fs from 'node:fs';
import path from 'node:path';
import type { APIRoute } from 'astro';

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

  const target = path.join(process.cwd(), '.studio-media', id);
  if (!fs.existsSync(target)) {
    return new Response('Not Found', { status: 404 });
  }

  const ext = path.extname(id).toLowerCase();
  const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';
  const data = fs.readFileSync(target);

  return new Response(data, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      'X-Content-Type-Options': 'nosniff',
    },
  });
};
