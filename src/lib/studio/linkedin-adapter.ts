import type { AdapterPublishResult, AdapterReconcileResult, PlatformAdapter, PublishPayload } from './adapters.ts';

export interface LinkedInAdapterConfig {
  accessToken?: string;
  authorUrn?: string; // e.g. "urn:li:person:..." or "urn:li:organization:..."
  enableLivePublish?: boolean;
  apiVersion?: string; // default "202506"
  fetchImpl?: typeof fetch;
}

const LINKEDIN_MAX_CHARS = 3000;

/**
 * LinkedIn REST Posts API adapter (Milestone B foundation).
 * Strictly gated behind `opts.dryRun === false`, `enableLivePublish === true`,
 * and valid `accessToken` + `authorUrn`. Never publishes unexpectedly.
 */
export function createLinkedInAdapter(config: LinkedInAdapterConfig = {}): PlatformAdapter {
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;
  const apiVersion = config.apiVersion || '202506';

  return {
    id: 'linkedin',
    label: 'LinkedIn Member Post',
    mode: 'automated',
    validate(payload: PublishPayload) {
      if (!payload.title?.trim() && !payload.markdown?.trim()) {
        return { ok: false, error: 'LinkedIn post body is required' };
      }
      if ((payload.markdown || '').length > LINKEDIN_MAX_CHARS) {
        return { ok: false, error: `LinkedIn post exceeds ${LINKEDIN_MAX_CHARS} characters` };
      }
      if (payload.contentRevision < 1) {
        return { ok: false, error: 'Content revision must be >= 1' };
      }
      return { ok: true };
    },
    async publish(payload, opts): Promise<AdapterPublishResult> {
      const check = this.validate(payload);
      if (!check.ok) return { outcome: 'permanent-error', error: check.error };

      if (opts.dryRun) {
        return {
          outcome: 'dry-run',
          externalPostId: `dryrun-linkedin-${opts.idempotencyKey.slice(0, 12)}`,
          summary: {
            dryRun: true,
            charCount: payload.markdown.length,
            hasCanonicalUrl: Boolean(payload.canonicalUrl),
          },
        };
      }

      if (!config.enableLivePublish) {
        return {
          outcome: 'permanent-error',
          error: 'LinkedIn live publishing is disabled until explicitly enabled.',
        };
      }
      if (!config.accessToken || !config.authorUrn) {
        return {
          outcome: 'permanent-error',
          error: 'LinkedIn accessToken and authorUrn are required for live posting.',
        };
      }

      const commentary = payload.canonicalUrl
        ? `${payload.markdown.trim()}\n\nRead the full post: ${payload.canonicalUrl}`
        : payload.markdown.trim();

      try {
        const res = await fetchImpl('https://api.linkedin.com/rest/posts', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.accessToken}`,
            'LinkedIn-Version': apiVersion,
            'X-Restli-Protocol-Version': '2.0.0',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            author: config.authorUrn,
            commentary,
            visibility: 'PUBLIC',
            distribution: {
              feedDistribution: 'MAIN_FEED',
              targetEntities: [],
              thirdPartyDistributionChannels: [],
            },
            lifecycleState: 'PUBLISHED',
            isReshareDisabledByAuthor: false,
          }),
        });

        if (res.status === 201 || res.status === 200) {
          const postId = res.headers.get('x-restli-id') || `li-${opts.idempotencyKey.slice(0, 12)}`;
          return {
            outcome: 'published',
            externalPostId: postId,
            externalUrl: `https://www.linkedin.com/feed/update/${encodeURIComponent(postId)}/`,
            summary: { apiVersion, authorUrn: config.authorUrn },
          };
        }
        if (res.status === 429 || res.status >= 500) {
          return { outcome: 'transient-error', error: `LinkedIn transient HTTP ${res.status}` };
        }
        const txt = await res.text().catch(() => '');
        return { outcome: 'permanent-error', error: `LinkedIn rejected (${res.status}): ${txt.slice(0, 180)}` };
      } catch (err) {
        return {
          outcome: 'ambiguous',
          error: `LinkedIn network error: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    },
    async reconcile(): Promise<AdapterReconcileResult> {
      return { state: 'unknown' };
    },
  };
}
