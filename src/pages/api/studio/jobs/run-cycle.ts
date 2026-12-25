import crypto from 'node:crypto';
import type { APIRoute } from 'astro';
import { authenticateStudioRequest, validateCsrf } from '../../../../lib/studio/auth';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { getTrafficDb } from '../../../../lib/traffic/db';
import { runScheduledPublishingCycle } from '../../../../lib/studio/scheduled-worker';
import { revalidateJobAgainstNotion } from '../../../../lib/studio/notion-revalidator';

export const prerender = false;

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

  const db = await getTrafficDb();
  if (!db) {
    return new Response(
      JSON.stringify({ ok: false, error: 'DAILYDEPLOY_DATABASE_URL is not configured' }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }

  let limit = 10;
  try {
    const body = (await request.json().catch(() => ({}))) as { limit?: number };
    if (typeof body.limit === 'number' && body.limit >= 1 && body.limit <= 50) {
      limit = Math.floor(body.limit);
    }
  } catch {
    // Keep default limit
  }

  const workerId = `studio-manual-${crypto.randomUUID().slice(0, 8)}`;
  try {
    const summary = await runScheduledPublishingCycle(db, {
      workerId,
      limit,
      siteUrl: env.SITE_URL,
      revalidateNotion: (job) => revalidateJobAgainstNotion(job, { env }),
    });
    return new Response(JSON.stringify({ ok: true, workerId, summary }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }
};
