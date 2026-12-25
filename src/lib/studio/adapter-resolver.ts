import type { NeonDbClient } from '../traffic/db.ts';
import { getPlatformAdapter, type DestinationId, type PlatformAdapter } from './adapters.ts';
import { decryptCredentials } from './credentials.ts';
import { createDevToAdapter } from './devto-adapter.ts';
import { createFacebookAdapter } from './facebook-adapter.ts';
import { createGitHubDispatchWebsiteAdapter, type DeployTarget } from './github-dispatch-adapter.ts';
import { createLinkedInAdapter } from './linkedin-adapter.ts';
import { createXAdapter } from './x-adapter.ts';

export interface AccountRow {
  id: string;
  platform: string;
  status: string;
  capabilities?: Record<string, unknown> | null;
  encrypted_credentials: string | null;
  token_expires_at: string | null;
}

export interface AdapterResolverOptions {
  db: NeonDbClient;
  credentialKey?: string;
  enableSocialPublishing?: boolean;
  enableStagingDeploy?: boolean;
  enableProductionDeploy?: boolean;
  deployTarget?: DeployTarget;
  githubRepo?: string;
  githubDispatchToken?: string;
  githubWorkflowFile?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Resolves a live or dry-run PlatformAdapter for a specific job destination and account.
 * - Decrypts account credentials strictly server-side via AES-256-GCM.
 * - Requires BOTH global `enableSocialPublishing === true` AND per-account `status === 'connected'`
 *   before enabling live social publishing.
 * - Keeps manual destinations (`instagram`, `hashnode`, `reddit`) strictly in `manual-queue` mode.
 */
export async function resolveAdapterForJob(
  destination: DestinationId,
  destinationAccountId: string | null | undefined,
  options: AdapterResolverOptions
): Promise<PlatformAdapter> {
  if (destination === 'daily-deploy') {
    return createGitHubDispatchWebsiteAdapter({
      repo: options.githubRepo,
      token: options.githubDispatchToken,
      workflowFile: options.githubWorkflowFile || 'publish.yml',
      target: options.deployTarget || 'dry-run',
      enableStagingDeploy: Boolean(options.enableStagingDeploy),
      enableProductionDeploy: Boolean(options.enableProductionDeploy),
      fetchImpl: options.fetchImpl,
    });
  }

  // Manual-queue platforms and portfolio remain handled by default adapters
  if (
    destination === 'portfolio' ||
    destination === 'instagram' ||
    destination === 'hashnode' ||
    destination === 'reddit'
  ) {
    return getPlatformAdapter(destination);
  }

  const globalSocialEnabled = Boolean(options.enableSocialPublishing);
  if (!globalSocialEnabled || !destinationAccountId || !options.credentialKey) {
    return getPlatformAdapter(destination);
  }

  const res = await options.db.query<AccountRow>(
    `SELECT id, platform, status, capabilities, encrypted_credentials, token_expires_at
     FROM dailydeploy.platform_accounts
     WHERE id = $1 AND platform = $2
     LIMIT 1`,
    [destinationAccountId, destination]
  );
  const row = res.rows[0];
  // Require BOTH global flag AND explicit per-account capabilities.liveEnabled === true
  const accountLiveEnabled = row?.capabilities?.liveEnabled === true;
  if (!row || row.status !== 'connected' || !accountLiveEnabled || !row.encrypted_credentials) {
    return getPlatformAdapter(destination);
  }

  // Expired token safety gate
  if (row.token_expires_at && Date.parse(row.token_expires_at) <= Date.now()) {
    return getPlatformAdapter(destination);
  }

  let creds: Record<string, string>;
  try {
    creds = decryptCredentials<Record<string, string>>(row.encrypted_credentials, options.credentialKey);
  } catch {
    return getPlatformAdapter(destination);
  }

  if (destination === 'linkedin') {
    return createLinkedInAdapter({
      accessToken: creds.accessToken,
      authorUrn: creds.authorUrn,
      enableLivePublish: true,
      fetchImpl: options.fetchImpl,
    });
  }
  if (destination === 'devto') {
    return createDevToAdapter({
      apiKey: creds.apiKey,
      enableLivePublish: true,
      fetchImpl: options.fetchImpl,
    });
  }
  if (destination === 'facebook') {
    return createFacebookAdapter({
      pageId: creds.pageId,
      pageAccessToken: creds.pageAccessToken,
      enableLivePublish: true,
      fetchImpl: options.fetchImpl,
    });
  }
  if (destination === 'x') {
    return createXAdapter({
      accessToken: creds.accessToken,
      enableLivePublish: true,
      fetchImpl: options.fetchImpl,
    });
  }

  return getPlatformAdapter(destination);
}
