import crypto from 'node:crypto';
import type { APIRoute } from 'astro';
import { authenticateStudioRequest, validateCsrf } from '../../../../lib/studio/auth';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { getTrafficDb } from '../../../../lib/traffic/db';
import { recordVerifiedWebsitePublication } from '../../../../lib/studio/job-repo';
import type { DestinationId } from '../../../../lib/studio/adapters';

export const prerender = false;

/**
 * Verifies a live deployed website article URL before transitioning a `dispatched`,
 * `deploying`, or `verifying` job to `published` and issuing an immutable `verified` receipt.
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

  let body: { jobId?: string };
  try {
    body = (await request.json()) as { jobId?: string };
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const jobId = (body.jobId || '').trim();
  if (!jobId || !/^[a-f0-9-]{32,36}$/i.test(jobId)) {
    return new Response(JSON.stringify({ ok: false, error: 'Valid jobId UUID is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const siteUrl = (env.SITE_URL || '').trim().replace(/\/+$/, '');
  if (!siteUrl || !/^https:\/\//i.test(siteUrl)) {
    return new Response(
      JSON.stringify({ ok: false, error: 'SITE_URL must be configured as an HTTPS origin before verifying deployments' }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }

  const db = await getTrafficDb();
  if (!db) {
    return new Response(JSON.stringify({ ok: false, error: 'DAILYDEPLOY_DATABASE_URL is not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const res = await db.query<Record<string, any>>(
    `SELECT id, destination, content_revision, approval_hash, status, payload_snapshot
     FROM dailydeploy.publication_jobs WHERE id = $1 LIMIT 1`,
    [jobId]
  );
  const row = res.rows[0];
  if (!row) {
    return new Response(JSON.stringify({ ok: false, error: 'Job not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  if (!['dispatched', 'deploying', 'verifying'].includes(String(row.status))) {
    return new Response(
      JSON.stringify({ ok: false, error: `Job status "${String(row.status)}" is not awaiting deployment verification` }),
      {
        status: 409,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }

  const slug = String(row.payload_snapshot?.slug || '').trim();
  const title = String(row.payload_snapshot?.title || '').trim();
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
    return new Response(JSON.stringify({ ok: false, error: 'Job payload is missing a valid slug' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const expectedUrl = `${siteUrl}/journal/${slug}/`;
  let liveRes: Response;
  try {
    liveRes = await fetch(expectedUrl, { method: 'GET' });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: `Failed to fetch live URL ${expectedUrl}: ${err instanceof Error ? err.message : String(err)}` }),
      {
        status: 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }

  if (!liveRes.ok) {
    return new Response(
      JSON.stringify({ ok: false, error: `Live URL returned HTTP ${liveRes.status} (expected 200)` }),
      {
        status: 502,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }

  const html = await liveRes.text();
  if (title && !html.includes(title)) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Live page responded 200 but does not yet contain the approved title' }),
      {
        status: 409,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }

  const recorded = await recordVerifiedWebsitePublication(
    db,
    {
      id: String(row.id),
      destination: row.destination as DestinationId,
      contentRevision: Number(row.content_revision),
      approvalHash: String(row.approval_hash),
    },
    expectedUrl,
    crypto.randomUUID(),
    session.email || 'studio-verifier'
  );

  if (!recorded) {
    return new Response(JSON.stringify({ ok: false, error: 'Failed to record verified publication receipt' }), {
      status: 409,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  return new Response(
    JSON.stringify({ ok: true, jobId, status: 'published', verifiedUrl: expectedUrl }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    }
  );
};
