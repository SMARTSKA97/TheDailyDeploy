import { createNeonHttpClient } from '../src/lib/traffic/db.ts';
import { resolveAdapterForJob } from '../src/lib/studio/adapter-resolver.ts';
import type { DeployTarget } from '../src/lib/studio/github-dispatch-adapter.ts';
import { revalidateJobAgainstNotion } from '../src/lib/studio/notion-revalidator.ts';
import { runScheduledPublishingCycle } from '../src/lib/studio/scheduled-worker.ts';
import { sendFailureAlert } from '../src/lib/studio/notifications.ts';

export interface PublisherWorkerEnv {
  DAILYDEPLOY_DATABASE_URL?: string;
  DATABASE_URL?: string;
  STUDIO_CREDENTIAL_KEY?: string;
  NOTION_TOKEN?: string;
  NOTION_PUBLICATIONS_DB_ID?: string;
  NOTION_PARENT_PAGE_ID?: string;
  GITHUB_REPO?: string;
  GITHUB_DISPATCH_TOKEN?: string;
  GITHUB_WORKFLOW_FILE?: string;
  SITE_URL?: string;
  DEPLOY_TARGET?: DeployTarget;
  ENABLE_STAGING_DEPLOY?: string;
  ENABLE_PRODUCTION_DEPLOY?: string;
  ENABLE_SOCIAL_PUBLISHING?: string;
  WORKER_ID?: string;
  ALERT_WEBHOOK_URL?: string;
  RESEND_API_KEY?: string;
  ALERT_EMAIL_TO?: string;
  ALERT_EMAIL_FROM?: string;
}

/**
 * Standalone Cloudflare Worker `scheduled()` entrypoint for Daily Deploy publishing.
 * - No AI dependency at publication time.
 * - Separates `dry-run`, `staging`, and `production` targets explicitly.
 * - Resolves account-backed social adapters only when ENABLE_SOCIAL_PUBLISHING === 'true'
 *   AND the target account is `connected` with a non-expired encrypted credential.
 */
export async function handleScheduledPublish(
  env: PublisherWorkerEnv,
  options: { fetchImpl?: typeof fetch; now?: Date; limit?: number } = {}
) {
  const dbUrl = (env.DAILYDEPLOY_DATABASE_URL || env.DATABASE_URL || '').trim();
  if (!dbUrl) {
    return { ok: false, error: 'DAILYDEPLOY_DATABASE_URL is not configured' };
  }

  const db = createNeonHttpClient(dbUrl);
  const enableStaging = env.ENABLE_STAGING_DEPLOY === 'true';
  const enableProd = env.ENABLE_PRODUCTION_DEPLOY === 'true';
  const enableSocial = env.ENABLE_SOCIAL_PUBLISHING === 'true';
  const deployTarget: DeployTarget = env.DEPLOY_TARGET || (enableProd ? 'production' : enableStaging ? 'staging' : 'dry-run');

  const workerId = env.WORKER_ID || `cf-cron-${Date.now()}`;
  const summary = await runScheduledPublishingCycle(db, {
    workerId,
    limit: options.limit ?? 10,
    now: options.now,
    siteUrl: env.SITE_URL,
    fetchImpl: options.fetchImpl,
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
        fetchImpl: options.fetchImpl,
      }),
    revalidateNotion: (job) =>
      revalidateJobAgainstNotion(job, {
        env: {
          NODE_ENV: 'production',
          NOTION_TOKEN: env.NOTION_TOKEN,
          NOTION_PUBLICATIONS_DB_ID: env.NOTION_PUBLICATIONS_DB_ID,
          NOTION_PARENT_PAGE_ID: env.NOTION_PARENT_PAGE_ID,
        },
        fetchImpl: options.fetchImpl,
      }),
  });

  if (summary.errors.length > 0 || summary.reconciledCount > 0) {
    await sendFailureAlert(
      {
        subject: `Publishing cycle attention needed (${summary.errors.length} error(s), ${summary.reconciledCount} reconciling)`,
        workerId,
        errors: summary.errors,
        reconciledCount: summary.reconciledCount,
      },
      {
        webhookUrl: env.ALERT_WEBHOOK_URL,
        resendApiKey: env.RESEND_API_KEY,
        alertEmailTo: env.ALERT_EMAIL_TO,
        alertEmailFrom: env.ALERT_EMAIL_FROM,
        fetchImpl: options.fetchImpl,
      }
    );
  }

  return { ok: true, workerId, enableProductionDeploy: enableProd, summary };
}

export default {
  async scheduled(_controller: unknown, env: PublisherWorkerEnv) {
    return handleScheduledPublish(env);
  },
};
