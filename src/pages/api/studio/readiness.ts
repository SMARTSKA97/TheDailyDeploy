import type { APIRoute } from 'astro';
import { authenticateStudioRequest } from '../../../lib/studio/auth';
import { getRuntimeEnv, getStudioMediaBucket } from '../../../lib/studio/env';
import { getTrafficDb } from '../../../lib/traffic/db';

export const prerender = false;

/**
 * Operational readiness readout for Daily Deploy Studio.
 * Reports ONLY non-secret booleans, migration names, counts, and missing config keys.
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

  const missing: string[] = [];
  const hasDbUrl = Boolean(env.DAILYDEPLOY_DATABASE_URL || env.DATABASE_URL);
  const hasNotionToken = Boolean(env.NOTION_TOKEN);
  const hasNotionTarget = Boolean(env.NOTION_PARENT_PAGE_ID || env.NOTION_PUBLICATIONS_DB_ID);
  const hasCredKey = Boolean(env.STUDIO_CREDENTIAL_KEY && env.STUDIO_CREDENTIAL_KEY.length >= 16);
  const hasGithubRepo = Boolean(env.GITHUB_REPO);
  const hasGithubToken = Boolean(env.GITHUB_DISPATCH_TOKEN);
  const hasSiteUrl = Boolean(env.SITE_URL && /^https:\/\//i.test(env.SITE_URL));
  const hasAlerts = Boolean(env.ALERT_WEBHOOK_URL || (env.RESEND_API_KEY && env.ALERT_EMAIL_TO));

  const bucket = await getStudioMediaBucket().catch(() => null);
  const hasR2 = Boolean(bucket);

  if (!hasDbUrl) missing.push('DAILYDEPLOY_DATABASE_URL');
  if (!hasNotionToken) missing.push('NOTION_TOKEN');
  if (!hasNotionTarget) missing.push('NOTION_PARENT_PAGE_ID (or NOTION_PUBLICATIONS_DB_ID)');
  if (!hasCredKey) missing.push('STUDIO_CREDENTIAL_KEY (16+ chars)');
  if (!hasR2) missing.push('STUDIO_MEDIA_BUCKET (R2 binding)');
  if (!hasGithubRepo) missing.push('GITHUB_REPO');
  if (!hasGithubToken) missing.push('GITHUB_DISPATCH_TOKEN');
  if (!hasSiteUrl) missing.push('SITE_URL (HTTPS)');

  let dbConnected = false;
  let globalPause: boolean | null = null;
  let migrations: string[] = [];
  const jobs = { pending: 0, dispatched: 0, reconciling: 0, failed: 0, overdue: 0, published: 0 };
  const accounts = { total: 0, connected: 0, expired: 0, expiringSoon: 0 };

  const db = await getTrafficDb();
  if (db) {
    try {
      const pauseRes = await db.query<{ value: unknown }>(
        `SELECT value FROM dailydeploy.studio_settings WHERE key = 'global_pause'`
      );
      dbConnected = true;
      globalPause = pauseRes.rows[0]?.value === true || pauseRes.rows[0]?.value === 'true';

      const migRes = await db.query<{ version: string }>(
        `SELECT version FROM dailydeploy.schema_migrations ORDER BY version ASC`
      ).catch(() => ({ rows: [] as Array<{ version: string }> }));
      migrations = migRes.rows.map((r) => r.version);

      const jobRes = await db.query<{ status: string; overdue: boolean; cnt: string }>(
        `SELECT status, (status = 'scheduled' AND scheduled_at_utc < now()) AS overdue, COUNT(*)::text AS cnt
         FROM dailydeploy.publication_jobs
         GROUP BY status, overdue`
      ).catch(() => ({ rows: [] as Array<{ status: string; overdue: boolean; cnt: string }> }));
      for (const r of jobRes.rows) {
        const n = Number(r.cnt) || 0;
        if (r.status === 'scheduled') jobs.pending += n;
        if (r.overdue) jobs.overdue += n;
        if (['dispatched', 'deploying', 'verifying'].includes(r.status)) jobs.dispatched += n;
        if (r.status === 'reconciling') jobs.reconciling += n;
        if (r.status === 'failed') jobs.failed += n;
        if (r.status === 'published') jobs.published += n;
      }

      const acctRes = await db.query<{ status: string; token_expires_at: string | null }>(
        `SELECT status, token_expires_at FROM dailydeploy.platform_accounts`
      ).catch(() => ({ rows: [] as Array<{ status: string; token_expires_at: string | null }> }));
      const nowMs = Date.now();
      const weekMs = 7 * 24 * 60 * 60 * 1000;
      accounts.total = acctRes.rows.length;
      for (const a of acctRes.rows) {
        if (a.status === 'connected') accounts.connected++;
        if (a.token_expires_at) {
          const exp = Date.parse(a.token_expires_at);
          if (exp <= nowMs) accounts.expired++;
          else if (exp <= nowMs + weekMs) accounts.expiringSoon++;
        }
      }
    } catch {
      dbConnected = false;
    }
  }

  return new Response(
    JSON.stringify({
      ok: true,
      states: {
        database: !hasDbUrl ? 'disabled' : dbConnected ? 'connected' : 'failed',
        notion: hasNotionToken && hasNotionTarget ? 'configured' : 'disabled',
        storage: hasR2 ? 'connected' : 'disabled',
        githubDispatch: hasGithubRepo && hasGithubToken ? 'configured' : 'disabled',
        staging: env.ENABLE_STAGING_DEPLOY === 'true' ? 'configured' : 'disabled',
        production: env.ENABLE_PRODUCTION_DEPLOY === 'true' ? 'configured' : 'disabled',
        social: env.ENABLE_SOCIAL_PUBLISHING === 'true' ? 'configured' : 'disabled',
        accounts:
          accounts.expired > 0
            ? 'expired'
            : accounts.connected > 0
              ? 'connected'
              : accounts.total > 0
                ? 'configured'
                : 'disabled',
      },
      database: { configured: hasDbUrl, connected: dbConnected, migrations, globalPause },
      notion: { tokenConfigured: hasNotionToken, targetConfigured: hasNotionTarget },
      storage: { r2Bound: hasR2 },
      githubDispatch: { repoConfigured: hasGithubRepo, tokenConfigured: hasGithubToken },
      deployment: {
        siteUrlConfigured: hasSiteUrl,
        stagingEnabled: env.ENABLE_STAGING_DEPLOY === 'true',
        productionEnabled: env.ENABLE_PRODUCTION_DEPLOY === 'true',
        socialEnabled: env.ENABLE_SOCIAL_PUBLISHING === 'true',
      },
      alerts: { configured: hasAlerts },
      jobs,
      accounts,
      missing,
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    }
  );
};
