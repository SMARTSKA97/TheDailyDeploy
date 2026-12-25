import type { AdapterPublishResult, AdapterReconcileResult, PlatformAdapter, PublishPayload } from './adapters.ts';

export interface XAdapterConfig {
  accessToken?: string; // OAuth 2.0 user context token with tweet.write scope
  enableLivePublish?: boolean;
  fetchImpl?: typeof fetch;
}

/**
 * X (Twitter) v2 API adapter (Milestone B).
 * Strictly gated behind `opts.dryRun === false`, `enableLivePublish === true`,
 * and valid OAuth 2.0 `accessToken`.
 */
export function createXAdapter(config: XAdapterConfig = {}): PlatformAdapter {
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;

  return {
    id: 'x',
    label: 'X (Post)',
    mode: 'automated',
    validate(payload: PublishPayload) {
      const text = (payload.markdown || '').trim();
      if (!text) return { ok: false, error: 'X post text is required' };
      if (text.length > 280) return { ok: false, error: `X single post exceeds 280 characters (${text.length})` };
      if (payload.contentRevision < 1) return { ok: false, error: 'Content revision must be >= 1' };
      return { ok: true };
    },
    async publish(payload, opts): Promise<AdapterPublishResult> {
      const check = this.validate(payload);
      if (!check.ok) return { outcome: 'permanent-error', error: check.error };

      if (opts.dryRun) {
        return {
          outcome: 'dry-run',
          externalPostId: `dryrun-x-${opts.idempotencyKey.slice(0, 12)}`,
          summary: { dryRun: true, charCount: payload.markdown.trim().length },
        };
      }
      if (!config.enableLivePublish) {
        return { outcome: 'permanent-error', error: 'X live publishing is disabled until explicitly enabled.' };
      }
      if (!config.accessToken) {
        return { outcome: 'permanent-error', error: 'X OAuth accessToken is required.' };
      }

      try {
        const res = await fetchImpl('https://api.x.com/2/tweets', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ text: payload.markdown.trim() }),
        });
        if (res.status === 201 || res.status === 200) {
          const data = (await res.json()) as { data?: { id?: string } };
          const id = data.data?.id || `x-${opts.idempotencyKey.slice(0, 12)}`;
          return {
            outcome: 'published',
            externalPostId: id,
            externalUrl: `https://x.com/i/web/status/${encodeURIComponent(id)}`,
          };
        }
        if (res.status === 429 || res.status >= 500) {
          return { outcome: 'transient-error', error: `X transient HTTP ${res.status}` };
        }
        const txt = await res.text().catch(() => '');
        return { outcome: 'permanent-error', error: `X rejected (${res.status}): ${txt.slice(0, 180)}` };
      } catch (err) {
        return { outcome: 'ambiguous', error: `X network error: ${err instanceof Error ? err.message : String(err)}` };
      }
    },
    async reconcile(): Promise<AdapterReconcileResult> {
      return { state: 'unknown' };
    },
  };
}
