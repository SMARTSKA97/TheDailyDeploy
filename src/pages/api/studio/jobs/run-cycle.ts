import crypto from 'node:crypto';
import type { APIRoute } from 'astro';
import { authenticateStudioRequest, validateCsrf } from '../../../../lib/studio/auth';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { getTrafficDb } from '../../../../lib/traffic/db';
import { runScheduledPublishingCycle } from '../../../../lib/studio/scheduled-worker';
import { revalidateJobAgainstNotion } from '../../../../lib/studio/notion-revalidator';
import { resolveAdapterForJob } from '../../../../lib/studio/adapter-resolver';
import type { DeployTarget } from '../../../../lib/studio/github-dispatch-adapter';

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

  const enableStaging = env.ENABLE_STAGING_DEPLOY === 'true';
  const enableProd = env.ENABLE_PRODUCTION_DEPLOY === 'true';
  const enableSocial = env.ENABLE_SOCIAL_PUBLISHING === 'true';
  const deployTarget: DeployTarget =
    (env.DEPLOY_TARGET as DeployTarget | undefined) ||
    (enableProd ? 'production' : enableStaging ? 'staging' : 'dry-run');

  const workerId = `studio-manual-${crypto.randomUUID().slice(0, 8)}`;
  try {
    const summary = await runScheduledPublishingCycle(db, {
      workerId,
      limit,
      siteUrl: env.SITE_URL,
      resolveAdapter: (job) =>
        resolveAdapterForJob(job.destination, job.destinationAccountId, {
          db,
          credentialKey: env.STUDIO_CREDENTIAL_KEY,
          enableSocialPublishing: enableSocial,
          enableStagingDeploy: enableStaging,
          enableProductionDeploy: enableProd,
          deployTarget,
          githubRepo: env.GITHUB_REPO,
          githubDispatchToken: env.GITHUB_DISPATCH_TOKEN,
          githubWorkflowFile: env.GITHUB_WORKFLOW_FILE,
        }),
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
