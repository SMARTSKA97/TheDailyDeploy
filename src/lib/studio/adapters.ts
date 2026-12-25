export type DestinationId =
  | 'daily-deploy'
  | 'portfolio'
  | 'linkedin'
  | 'facebook'
  | 'x'
  | 'devto'
  | 'instagram'
  | 'hashnode'
  | 'reddit';

export interface PublishPayload {
  notionPageId: string;
  contentRevision: number;
  title: string;
  slug?: string;
  markdown: string;
  canonicalUrl?: string;
  tags?: string[];
  mediaIds?: string[];
}

export interface AdapterPublishResult {
  outcome: 'published' | 'dispatched' | 'dry-run' | 'ambiguous' | 'transient-error' | 'permanent-error';
  externalPostId?: string;
  externalUrl?: string;
  workflowRunId?: string;
  summary?: Record<string, unknown>;
  error?: string;
}

export interface AdapterReconcileResult {
  state: 'found' | 'not-found' | 'unknown';
  externalPostId?: string;
  externalUrl?: string;
}

export interface PlatformAdapter {
  readonly id: DestinationId;
  readonly label: string;
  readonly mode: 'automated' | 'manual-queue';
  validate(payload: PublishPayload): { ok: boolean; error?: string };
  publish(payload: PublishPayload, opts: { dryRun: boolean; idempotencyKey: string }): Promise<AdapterPublishResult>;
  reconcile(idempotencyKey: string): Promise<AdapterReconcileResult>;
}

const AUTOMATED_SPECS: Array<{ id: DestinationId; label: string; maxChars?: number; requiresSlug?: boolean }> = [
  { id: 'daily-deploy', label: 'Daily Deploy Website', requiresSlug: true },
  { id: 'portfolio', label: 'Portfolio Integration' },
  { id: 'linkedin', label: 'LinkedIn Member Post', maxChars: 3000 },
  { id: 'facebook', label: 'Facebook Page', maxChars: 63206 },
  { id: 'x', label: 'X (Thread / Post)', maxChars: 280 },
  { id: 'devto', label: 'DEV Community', requiresSlug: false },
];

export const MANUAL_QUEUE_DESTINATIONS = new Set<DestinationId>(['instagram', 'hashnode', 'reddit']);

function makeDryRunId(dest: DestinationId, key: string): string {
  return `dryrun-${dest}-${key.slice(0, 12)}`;
}

function buildAutomatedAdapter(spec: {
  id: DestinationId;
  label: string;
  maxChars?: number;
  requiresSlug?: boolean;
}): PlatformAdapter {
  return {
    id: spec.id,
    label: spec.label,
    mode: 'automated',
    validate(payload) {
      if (!payload.title?.trim()) return { ok: false, error: 'Title is required' };
      if (!payload.markdown?.trim()) return { ok: false, error: 'Markdown content is required' };
      if (spec.requiresSlug && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(payload.slug || '')) {
        return { ok: false, error: `${spec.label} requires a valid lowercase hyphenated slug` };
      }
      if (payload.contentRevision < 1) return { ok: false, error: 'Content revision must be >= 1' };
      return { ok: true };
    },
    async publish(payload, opts) {
      const check = this.validate(payload);
      if (!check.ok) return { outcome: 'permanent-error', error: check.error };
      if (opts.dryRun) {
        const fakeId = makeDryRunId(spec.id, opts.idempotencyKey);
        return {
          outcome: 'dry-run',
          externalPostId: fakeId,
          externalUrl: `https://example.invalid/${spec.id}/${fakeId}`,
          summary: { dryRun: true, title: payload.title, revision: payload.contentRevision },
        };
      }
      // Live external calls are intentionally gated off until explicit operator authorization
      // and server-side OAuth/API credentials are enabled.
      return {
        outcome: 'permanent-error',
        error: `${spec.label} live publishing is disabled pending explicit authorization and account credentials.`,
      };
    },
    async reconcile() {
      return { state: 'unknown' };
    },
  };
}

function buildManualQueueAdapter(id: DestinationId, label: string): PlatformAdapter {
  return {
    id,
    label,
    mode: 'manual-queue',
    validate(payload) {
      if (!payload.title?.trim() || !payload.markdown?.trim()) {
        return { ok: false, error: 'Title and content are required for manual queue items' };
      }
      return { ok: true };
    },
    async publish(payload, opts) {
      const check = this.validate(payload);
      if (!check.ok) return { outcome: 'permanent-error', error: check.error };
      const refId = `manual-${id}-${opts.idempotencyKey.slice(0, 12)}`;
      return {
        outcome: opts.dryRun ? 'dry-run' : 'published',
        externalPostId: refId,
        summary: {
          mode: 'manual-queue',
          destination: id,
          instructions: `Copy content and download attached media to publish on ${label}.`,
        },
      };
    },
    async reconcile() {
      return { state: 'unknown' };
    },
  };
}

export const PLATFORM_ADAPTERS: Record<DestinationId, PlatformAdapter> = {
  'daily-deploy': buildAutomatedAdapter(AUTOMATED_SPECS[0]),
  portfolio: buildAutomatedAdapter(AUTOMATED_SPECS[1]),
  linkedin: buildAutomatedAdapter(AUTOMATED_SPECS[2]),
  facebook: buildAutomatedAdapter(AUTOMATED_SPECS[3]),
  x: buildAutomatedAdapter(AUTOMATED_SPECS[4]),
  devto: buildAutomatedAdapter(AUTOMATED_SPECS[5]),
  instagram: buildManualQueueAdapter('instagram', 'Instagram'),
  hashnode: buildManualQueueAdapter('hashnode', 'Hashnode'),
  reddit: buildManualQueueAdapter('reddit', 'Reddit'),
};

export function getPlatformAdapter(id: DestinationId): PlatformAdapter {
  return PLATFORM_ADAPTERS[id];
}

export function listPlatformCapabilities() {
  return Object.values(PLATFORM_ADAPTERS).map((a) => ({
    id: a.id,
    label: a.label,
    mode: a.mode,
    liveEnabledByDefault: false,
  }));
}
