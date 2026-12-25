import fs from 'node:fs';
import path from 'node:path';
import type { APIRoute } from 'astro';
import { getRuntimeEnv, getStudioMediaBucket } from '../../../../lib/studio/env';
import { MAX_STUDIO_MEDIA_BYTES, validateStudioUpload } from '../../../../lib/studio/media-studio';
import { registerMediaAssetInNotion } from '../../../../lib/studio/notion-creator';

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

    if (file.size <= 0 || file.size > MAX_STUDIO_MEDIA_BYTES) {
      return new Response(
        JSON.stringify({ ok: false, error: `File size must be between 1 byte and ${MAX_STUDIO_MEDIA_BYTES} bytes` }),
        { status: 413, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
      );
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
    const r2Key = `studio-media/${check.sha256}${ext}`;
    const bucket = await getStudioMediaBucket();

    let deduplicated = false;
    let storage: 'r2' | 'local-dev' = 'local-dev';

    if (bucket) {
      storage = 'r2';
      const existing = await bucket.head(r2Key).catch(() => null);
      if (existing) {
        deduplicated = true;
      } else {
        await bucket.put(r2Key, check.sanitizedBuffer, {
          httpMetadata: { contentType: file.type },
          customMetadata: { sha256: check.sha256, fileId },
        });
      }
    } else if (import.meta.env?.PROD) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Durable R2 media storage (STUDIO_MEDIA_BUCKET) is not configured in production' }),
        { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
      );
    } else {
      const mediaDir = path.join(process.cwd(), '.studio-media');
      fs.mkdirSync(mediaDir, { recursive: true });
      const target = path.join(mediaDir, fileId);
      deduplicated = fs.existsSync(target);
      if (!deduplicated) {
        fs.writeFileSync(target, check.sanitizedBuffer);
      }
    }

    const registerNotion = String(form.get('registerNotion') || '') === 'true';
    const altText = String(form.get('alt') || file.name || 'Uploaded image').trim();
    const storyPageId = String(form.get('storyPageId') || '').trim() || null;
    let notionMediaPageId: string | null = null;
    let notionRegistrationError: string | null = null;

    if (registerNotion) {
      const env = await getRuntimeEnv();
      const reg = await registerMediaAssetInNotion(
        { name: file.name || fileId, alt: altText, sha256: check.sha256, storyPageId },
        { env },
      );
      if (reg.ok && reg.pageId) {
        notionMediaPageId = reg.pageId;
      } else {
        notionRegistrationError = reg.error || 'Failed to register asset in Notion Media Library';
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        fileId,
        sha256: check.sha256,
        deduplicated,
        storage,
        privateUrl: `/api/studio/media/file/${fileId}/`,
        notionMediaPageId,
        notionRegistrationError,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Upload failed' }),
      { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
    );
  }
};
