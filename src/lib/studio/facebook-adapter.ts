import type { AdapterPublishResult, AdapterReconcileResult, PlatformAdapter, PublishPayload } from './adapters.ts';

export interface FacebookAdapterConfig {
  pageId?: string;
  pageAccessToken?: string;
  apiVersion?: string; // default "v21.0"
  enableLivePublish?: boolean;
  fetchImpl?: typeof fetch;
}

/**
 * Facebook Page Graph API adapter (Milestone B).
 * Strictly gated behind `opts.dryRun === false`, `enableLivePublish === true`,
 * and valid `pageId` + `pageAccessToken`.
 */
export function createFacebookAdapter(config: FacebookAdapterConfig = {}): PlatformAdapter {
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;
  const apiVersion = config.apiVersion || 'v21.0';

  return {
    id: 'facebook',
    label: 'Facebook Page',
    mode: 'automated',
    validate(payload: PublishPayload) {
      if (!payload.markdown?.trim()) return { ok: false, error: 'Facebook post body is required' };
      if (payload.markdown.length > 63206) return { ok: false, error: 'Facebook post exceeds 63,206 characters' };
      if (payload.contentRevision < 1) return { ok: false, error: 'Content revision must be >= 1' };
      return { ok: true };
    },
    async publish(payload, opts): Promise<AdapterPublishResult> {
      const check = this.validate(payload);
      if (!check.ok) return { outcome: 'permanent-error', error: check.error };

      if (opts.dryRun) {
        return {
          outcome: 'dry-run',
          externalPostId: `dryrun-facebook-${opts.idempotencyKey.slice(0, 12)}`,
          summary: { dryRun: true, charCount: payload.markdown.length, hasLink: Boolean(payload.canonicalUrl) },
        };
      }
      if (!config.enableLivePublish) {
        return { outcome: 'permanent-error', error: 'Facebook live publishing is disabled until explicitly enabled.' };
      }
      if (!config.pageId || !config.pageAccessToken) {
        return { outcome: 'permanent-error', error: 'Facebook pageId and pageAccessToken are required.' };
      }

      const endpoint = `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(config.pageId)}/feed`;
      try {
        const res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: payload.markdown.trim(),
            ...(payload.canonicalUrl ? { link: payload.canonicalUrl } : {}),
            access_token: config.pageAccessToken,
          }),
        });
        if (res.status === 200 || res.status === 201) {
          const data = (await res.json()) as { id?: string };
          return {
            outcome: 'published',
            externalPostId: data.id || `fb-${opts.idempotencyKey.slice(0, 12)}`,
            externalUrl: data.id ? `https://www.facebook.com/${encodeURIComponent(data.id)}` : undefined,
          };
        }
        if (res.status === 429 || res.status >= 500) {
          return { outcome: 'transient-error', error: `Facebook transient HTTP ${res.status}` };
        }
        const txt = await res.text().catch(() => '');
        return { outcome: 'permanent-error', error: `Facebook rejected (${res.status}): ${txt.slice(0, 180)}` };
      } catch (err) {
        return { outcome: 'ambiguous', error: `Facebook network error: ${err instanceof Error ? err.message : String(err)}` };
      }
    },
    async reconcile(): Promise<AdapterReconcileResult> {
      return { state: 'unknown' };
    },
  };
}
