import type { APIRoute } from 'astro';
import { authenticateStudioRequest, validateCsrf } from '../../../../lib/studio/auth';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { readZipEntries } from '../../../../lib/studio/zip-writer';

export const prerender = false;

const MAX_IMPORT_BYTES = 15 * 1024 * 1024;
const MAX_ENTRIES = 100;

/**
 * Safely parses an uploaded AI-edited review ZIP (or JSON) package and returns
 * text/Markdown drafts for human review inside Studio.
 * NEVER writes to Notion automatically and rejects path traversal entries.
 */
export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const session = await authenticateStudioRequest(request, env);
  if (!session.authenticated) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  const csrf = validateCsrf(request, session);
  if (!csrf.ok) {
    return new Response(JSON.stringify({ ok: false, error: csrf.reason }), {
      status: 403,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return new Response(JSON.stringify({ ok: false, error: 'Missing file field' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
    if (file.size <= 0 || file.size > MAX_IMPORT_BYTES) {
      return new Response(JSON.stringify({ ok: false, error: `Import file must be <= ${MAX_IMPORT_BYTES} bytes` }), {
        status: 413,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const nameLower = (file.name || '').toLowerCase();

    if (nameLower.endsWith('.json') || file.type === 'application/json') {
      const parsed = JSON.parse(buf.toString('utf8'));
      return new Response(JSON.stringify({ ok: true, kind: 'json', drafts: parsed, appliedToNotion: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    if (!nameLower.endsWith('.zip') && file.type !== 'application/zip') {
      return new Response(JSON.stringify({ ok: false, error: 'Only .zip or .json review packages are supported' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    const entries = readZipEntries(buf);
    if (entries.length > MAX_ENTRIES) {
      return new Response(JSON.stringify({ ok: false, error: `ZIP exceeds maximum of ${MAX_ENTRIES} entries` }), {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    const drafts: Array<{ name: string; content: string }> = [];
    for (const entry of entries) {
      if (entry.name.includes('..') || entry.name.startsWith('/') || entry.name.includes('\\')) {
        return new Response(JSON.stringify({ ok: false, error: `Unsafe path rejected in ZIP: "${entry.name}"` }), {
          status: 400,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      if (/\.(md|txt|json)$/i.test(entry.name)) {
        drafts.push({ name: entry.name, content: entry.data.toString('utf8') });
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        kind: 'zip',
        entryCount: entries.length,
        drafts,
        appliedToNotion: false,
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Failed to parse import package' }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }
};
