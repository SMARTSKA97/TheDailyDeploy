import type { APIRoute } from 'astro';
import { authenticateStudioRequest } from '../../../../lib/studio/auth';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { getTrafficDb } from '../../../../lib/traffic/db';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const session = await authenticateStudioRequest(request, env);
  if (!session.authenticated) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const db = await getTrafficDb();
  if (!db) {
    return new Response(
      JSON.stringify({ ok: false, error: 'DAILYDEPLOY_DATABASE_URL is not configured', jobs: [] }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }

  const url = new URL(request.url);
  const statusFilter = (url.searchParams.get('status') || '').trim();
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || '50') || 50));

  try {
    const res = statusFilter
      ? await db.query(
          `SELECT id, idempotency_key, notion_page_id, content_kind, destination, destination_account_id,
                  content_revision, approved_revision, synthetic, dry_run, scheduled_at_utc,
                  status, attempts, max_attempts, next_retry_at, lease_owner, lease_expires_at,
                  last_error, created_at, updated_at
           FROM dailydeploy.publication_jobs
           WHERE status = $1
           ORDER BY scheduled_at_utc DESC
           LIMIT $2`,
          [statusFilter, limit]
        )
      : await db.query(
          `SELECT id, idempotency_key, notion_page_id, content_kind, destination, destination_account_id,
                  content_revision, approved_revision, synthetic, dry_run, scheduled_at_utc,
                  status, attempts, max_attempts, next_retry_at, lease_owner, lease_expires_at,
                  last_error, created_at, updated_at
           FROM dailydeploy.publication_jobs
           ORDER BY scheduled_at_utc DESC
           LIMIT $1`,
          [limit]
        );

    return new Response(JSON.stringify({ ok: true, jobs: res.rows }), {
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
