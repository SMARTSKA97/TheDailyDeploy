import { createNeonHttpClient } from '../src/lib/traffic/db.ts';
import { getPlatformAdapter, type DestinationId } from '../src/lib/studio/adapters.ts';
import { createGitHubDispatchWebsiteAdapter } from '../src/lib/studio/github-dispatch-adapter.ts';
import { revalidateJobAgainstNotion } from '../src/lib/studio/notion-revalidator.ts';
import { runScheduledPublishingCycle } from '../src/lib/studio/scheduled-worker.ts';

export interface PublisherWorkerEnv {
  DAILYDEPLOY_DATABASE_URL?: string;
  DATABASE_URL?: string;
  NOTION_TOKEN?: string;
  NOTION_PUBLICATIONS_DB_ID?: string;
  NOTION_PARENT_PAGE_ID?: string;
  GITHUB_REPO?: string;
  GITHUB_DISPATCH_TOKEN?: string;
  GITHUB_WORKFLOW_FILE?: string;
  ENABLE_PRODUCTION_DEPLOY?: string;
  WORKER_ID?: string;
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

  return { ok: true, workerId, enableProductionDeploy: enableProd, summary };
}

export default {
  async scheduled(_controller: unknown, env: PublisherWorkerEnv) {
    return handleScheduledPublish(env);
  },
};
