import crypto from 'node:crypto';
import type { APIRoute } from 'astro';
import { authenticateStudioRequest, validateCsrf } from '../../../../lib/studio/auth';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { getTrafficDb } from '../../../../lib/traffic/db';
import { recordVerifiedWebsitePublication } from '../../../../lib/studio/job-repo';
import { verifyDeployedWebsitePublication } from '../../../../lib/studio/deployment-verifier';
import type { DestinationId } from '../../../../lib/studio/adapters';

export const prerender = false;

/**
 * Verifies a live deployed website article using exact `/deployment-manifest.json`
 * metadata (`slug`, `revision`, SHA-256 `contentHash`, and `mediaCount`) plus an HTTP 200
 * check on the resolved public route before issuing an immutable `verified` receipt.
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
    `SELECT id, destination, content_kind, content_revision, approval_hash, status, payload_snapshot, media_manifest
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

  const check = await verifyDeployedWebsitePublication({
    siteUrl,
    slug: String(row.payload_snapshot?.slug || ''),
    contentRevision: Number(row.content_revision),
    markdown: String(row.payload_snapshot?.markdown || ''),
    contentKind: String(row.content_kind || 'journal'),
    expectedMediaCount: Array.isArray(row.media_manifest) ? row.media_manifest.length : 0,
  });

  if (check.status !== 'verified' || !check.verifiedUrl) {
    return new Response(
      JSON.stringify({ ok: false, status: check.status, error: check.reason || 'Deployment not yet verified' }),
      {
        status: check.status === 'mismatch' ? 409 : 502,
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
    check.verifiedUrl,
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
    JSON.stringify({
      ok: true,
      jobId,
      status: 'published',
      verifiedUrl: check.verifiedUrl,
      verifiedRevision: check.matchedEntry?.revision,
      contentHash: check.matchedEntry?.contentHash,
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    }
  );
};
