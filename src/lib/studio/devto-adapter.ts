import type { AdapterPublishResult, AdapterReconcileResult, PlatformAdapter, PublishPayload } from './adapters.ts';

export interface DevToAdapterConfig {
  apiKey?: string;
  enableLivePublish?: boolean;
  fetchImpl?: typeof fetch;
}

/**
 * DEV Community (Forem) API adapter (Milestone B foundation).
 * Strictly gated behind `opts.dryRun === false`, `enableLivePublish === true`,
 * and a valid `apiKey`. Supports canonical URLs pointing back to Daily Deploy.
 */
export function createDevToAdapter(config: DevToAdapterConfig = {}): PlatformAdapter {
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;

  return {
    id: 'devto',
    label: 'DEV Community',
    mode: 'automated',
    validate(payload: PublishPayload) {
      if (!payload.title?.trim()) return { ok: false, error: 'DEV Community title is required' };
      if (!payload.markdown?.trim()) return { ok: false, error: 'DEV Community markdown body is required' };
      if (payload.contentRevision < 1) return { ok: false, error: 'Content revision must be >= 1' };
      return { ok: true };
    },
    async publish(payload, opts): Promise<AdapterPublishResult> {
      const check = this.validate(payload);
      if (!check.ok) return { outcome: 'permanent-error', error: check.error };

      const tags = (payload.tags || [])
        .map((t) => t.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20))
        .filter(Boolean)
        .slice(0, 4);

      if (opts.dryRun) {
        return {
          outcome: 'dry-run',
          externalPostId: `dryrun-devto-${opts.idempotencyKey.slice(0, 12)}`,
          summary: {
            dryRun: true,
            title: payload.title,
            canonicalUrl: payload.canonicalUrl ?? null,
            tags,
          },
        };
      }

      if (!config.enableLivePublish) {
        return {
          outcome: 'permanent-error',
          error: 'DEV Community live publishing is disabled until explicitly enabled.',
        };
      }
      if (!config.apiKey) {
        return {
          outcome: 'permanent-error',
          error: 'DEV Community apiKey is required for live posting.',
        };
      }

      try {
        const res = await fetchImpl('https://dev.to/api/articles', {
          method: 'POST',
          headers: {
            'api-key': config.apiKey,
            'Content-Type': 'application/json',
            Accept: 'application/vnd.forem.api-v1+json',
          },
          body: JSON.stringify({
            article: {
              title: payload.title.trim(),
              body_markdown: payload.markdown,
              published: true,
              ...(payload.canonicalUrl ? { canonical_url: payload.canonicalUrl } : {}),
              ...(tags.length > 0 ? { tags } : {}),
            },
          }),
        });

        if (res.status === 201 || res.status === 200) {
          const data = (await res.json()) as { id?: number | string; url?: string };
          return {
            outcome: 'published',
            externalPostId: data.id != null ? String(data.id) : `devto-${opts.idempotencyKey.slice(0, 12)}`,
            externalUrl: data.url,
            summary: { id: data.id ?? null, tags },
          };
        }
        if (res.status === 429 || res.status >= 500) {
          return { outcome: 'transient-error', error: `DEV Community transient HTTP ${res.status}` };
        }
        const txt = await res.text().catch(() => '');
        return { outcome: 'permanent-error', error: `DEV Community rejected (${res.status}): ${txt.slice(0, 180)}` };
      } catch (err) {
        return {
          outcome: 'ambiguous',
          error: `DEV Community network error: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    },
    async reconcile(): Promise<AdapterReconcileResult> {
      return { state: 'unknown' };
    },
  };
}
