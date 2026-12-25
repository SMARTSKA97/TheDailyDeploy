import type { AdapterPublishResult, AdapterReconcileResult, PlatformAdapter, PublishPayload } from './adapters.ts';

export interface GitHubDispatchConfig {
  repo?: string; // e.g. "owner/repo"
  workflowFile?: string; // default "publish.yml"
  ref?: string; // default "main"
  token?: string;
  enableProductionDeploy?: boolean;
  fetchImpl?: typeof fetch;
}

/**
 * Production-safe PlatformAdapter for the Daily Deploy static website.
 * Triggers GitHub Actions workflow_dispatch ONLY when:
 *   - opts.dryRun === false
 *   - config.enableProductionDeploy === true
 *   - config.repo and config.token are provided
 * Otherwise executes safely in dry-run mode or returns a permanent gated error.
 */
export function createGitHubDispatchWebsiteAdapter(config: GitHubDispatchConfig = {}): PlatformAdapter {
  const workflowFile = config.workflowFile || 'publish.yml';
  const ref = config.ref || 'main';
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;

  return {
    id: 'daily-deploy',
    label: 'Daily Deploy Website (GitHub Actions)',
    mode: 'automated',
    validate(payload: PublishPayload) {
      if (!payload.title?.trim()) return { ok: false, error: 'Title is required' };
      if (!payload.markdown?.trim()) return { ok: false, error: 'Markdown content is required' };
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(payload.slug || '')) {
        return { ok: false, error: 'Daily Deploy Website requires a valid lowercase hyphenated slug' };
      }
      if (payload.contentRevision < 1) return { ok: false, error: 'Content revision must be >= 1' };
      return { ok: true };
    },
    async publish(payload, opts): Promise<AdapterPublishResult> {
      const check = this.validate(payload);
      if (!check.ok) return { outcome: 'permanent-error', error: check.error };

      if (opts.dryRun) {
        return {
          outcome: 'dry-run',
          externalPostId: `dryrun-daily-deploy-${opts.idempotencyKey.slice(0, 12)}`,
          externalUrl: undefined,
          summary: {
            dryRun: true,
            workflowFile,
            ref,
            slug: payload.slug,
            revision: payload.contentRevision,
          },
        };
      }

      if (!config.enableProductionDeploy) {
        return {
          outcome: 'permanent-error',
          error: 'Website production dispatch blocked: ENABLE_PRODUCTION_DEPLOY is not true.',
        };
      }
      if (!config.repo || !config.token) {
        return {
          outcome: 'permanent-error',
          error: 'Website production dispatch requires GITHUB_REPO and GITHUB_DISPATCH_TOKEN.',
        };
      }

      const endpoint = `https://api.github.com/repos/${config.repo}/actions/workflows/${encodeURIComponent(workflowFile)}/dispatches`;
      try {
        const res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.token}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'Content-Type': 'application/json',
            'User-Agent': 'DailyDeploy-Studio-Publisher',
          },
          body: JSON.stringify({
            ref,
            inputs: { dry_run: 'false' },
          }),
        });

        if (res.status === 204 || res.status === 200) {
          return {
            outcome: 'dispatched',
            externalPostId: `gha-${workflowFile}-${opts.idempotencyKey.slice(0, 12)}`,
            summary: {
              repo: config.repo,
              workflowFile,
              ref,
              dispatched: true,
              note: 'Workflow accepted by GitHub Actions; job stays in dispatched until live URL verification issues a verified receipt.',
            },
          };
        }
        if (res.status === 429 || res.status >= 500) {
          return {
            outcome: 'transient-error',
            error: `GitHub dispatch transient HTTP ${res.status}`,
          };
        }
        const txt = await res.text().catch(() => '');
        return {
          outcome: 'permanent-error',
          error: `GitHub dispatch rejected (${res.status}): ${txt.slice(0, 180)}`,
        };
      } catch (err) {
        return {
          outcome: 'ambiguous',
          error: `GitHub dispatch network error: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    },
    async reconcile(): Promise<AdapterReconcileResult> {
      return { state: 'unknown' };
    },
  };
}
