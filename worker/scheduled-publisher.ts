import { createNeonHttpClient } from '../src/lib/traffic/db.ts';
import { getPlatformAdapter, type DestinationId } from '../src/lib/studio/adapters.ts';
import { createGitHubDispatchWebsiteAdapter } from '../src/lib/studio/github-dispatch-adapter.ts';
import { revalidateJobAgainstNotion } from '../src/lib/studio/notion-revalidator.ts';
import { runScheduledPublishingCycle } from '../src/lib/studio/scheduled-worker.ts';
import { sendFailureAlert } from '../src/lib/studio/notifications.ts';

export interface PublisherWorkerEnv {
  DAILYDEPLOY_DATABASE_URL?: string;
  DATABASE_URL?: string;
  NOTION_TOKEN?: string;
  NOTION_PUBLICATIONS_DB_ID?: string;
  NOTION_PARENT_PAGE_ID?: string;
  GITHUB_REPO?: string;
  GITHUB_DISPATCH_TOKEN?: string;
  GITHUB_WORKFLOW_FILE?: string;
  SITE_URL?: string;
  ENABLE_PRODUCTION_DEPLOY?: string;
  WORKER_ID?: string;
  ALERT_WEBHOOK_URL?: string;
  RESEND_API_KEY?: string;
  ALERT_EMAIL_TO?: string;
  ALERT_EMAIL_FROM?: string;
}

/**
 * Standalone Cloudflare Worker `scheduled()` entrypoint for Daily Deploy publishing.
 * - No AI dependency at publication time.
 * - Keeps all social live adapters disabled.
 * - Dispatches GitHub Actions publish.yml only when ENABLE_PRODUCTION_DEPLOY === 'true'.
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
  const enableProd = env.ENABLE_PRODUCTION_DEPLOY === 'true';
  const websiteAdapter = createGitHubDispatchWebsiteAdapter({
    repo: env.GITHUB_REPO,
    token: env.GITHUB_DISPATCH_TOKEN,
    workflowFile: env.GITHUB_WORKFLOW_FILE || 'publish.yml',
    enableProductionDeploy: enableProd,
    fetchImpl: options.fetchImpl,
  });

  const workerId = env.WORKER_ID || `cf-cron-${Date.now()}`;
  const summary = await runScheduledPublishingCycle(db, {
    workerId,
    limit: options.limit ?? 10,
    now: options.now,
    siteUrl: env.SITE_URL,
    fetchImpl: options.fetchImpl,
    adapterFor: (destination: DestinationId) =>
      destination === 'daily-deploy' ? websiteAdapter : getPlatformAdapter(destination),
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
