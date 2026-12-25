import type { APIRoute } from 'astro';
import { authenticateStudioRequest } from '../../../../lib/studio/auth';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { getTrafficDb } from '../../../../lib/traffic/db';

export const prerender = false;

/**
 * Lists connected platform accounts (metadata only — NEVER selects or returns encrypted_credentials).
 */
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
      JSON.stringify({ ok: false, error: 'DAILYDEPLOY_DATABASE_URL is not configured', accounts: [] }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }

  try {
    const res = await db.query(
      `SELECT id, platform, account_label, external_account_id, connection_mode,
              status, capabilities, token_expires_at, last_health_check_at, last_error,
              created_at, updated_at
       FROM dailydeploy.platform_accounts
       ORDER BY platform ASC, created_at ASC`
    );
    return new Response(JSON.stringify({ ok: true, accounts: res.rows }), {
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
