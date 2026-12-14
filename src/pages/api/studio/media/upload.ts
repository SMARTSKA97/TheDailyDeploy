import fs from 'node:fs';
import path from 'node:path';
import type { APIRoute } from 'astro';
import { validateStudioUpload } from '../../../../lib/studio/media-studio';

export const prerender = false;

const EXT_BY_MIME: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return new Response(JSON.stringify({ ok: false, error: 'Missing file field' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const check = validateStudioUpload({ mimeType: file.type, data: buf });
    if (!check.ok || !check.sha256 || !check.sanitizedBuffer) {
      return new Response(JSON.stringify({ ok: false, error: check.error }), {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    const ext = EXT_BY_MIME[file.type] || '.bin';
    const fileId = `${check.sha256.slice(0, 16)}${ext}`;
    const mediaDir = path.join(process.cwd(), '.studio-media');
    fs.mkdirSync(mediaDir, { recursive: true });
    const target = path.join(mediaDir, fileId);
    const deduplicated = fs.existsSync(target);
    if (!deduplicated) {
      fs.writeFileSync(target, check.sanitizedBuffer);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        fileId,
        sha256: check.sha256,
        deduplicated,
        privateUrl: `/api/studio/media/file/${fileId}/`,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Upload failed' }),
      { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
    );
  }
};
