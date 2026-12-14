import { loadPreviewCache } from '../publishing/preview-sync.mjs';

export interface PreviewMediaPlaceholder {
  id: string;
  status: string;
  synthetic: boolean;
  url: string;
  alt: string;
  accessibleForProd: boolean;
  reason: string | null;
}

export interface PreviewEntry {
  id: string;
  slug: string;
  title: string;
  status: string;
  platform: string | null;
  revision: number | null;
  approvedRevision: number | null;
  publicApproval: boolean;
  synthetic: boolean;
  developedAt: string;
  dueAt: string | null;
  markdown: string;
  html: string;
  readingTimeMinutes: number;
  media: Array<{ id: string; url: string; alt: string }>;
  mediaPlaceholders: PreviewMediaPlaceholder[];
  eligibleForProd: boolean;
  validationWarnings: string[];
}

export interface PreviewDiagnostics {
  mode: string;
  notionConnectivity: 'connected' | 'error';
  credentialSource: string;
  publicationsDbResolved: boolean;
  lastSyncedAt: string;
  error: string | null;
  counts: {
    totalRetrieved: number;
    draft: number;
    needsReview: number;
    availableToDeploy: number;
    scheduledFuture: number;
    published: number;
    syntheticHidden: number;
    eligibleForProd: number;
    rejectedForProd: number;
  };
  mediaSummary: {
    totalRelations: number;
    cleared: number;
    inaccessibleOrPrivate: number;
  };
  records: Array<Record<string, unknown>>;
}

export function getPrivatePreviewState(): {
  entries: PreviewEntry[];
  diagnostics: PreviewDiagnostics | null;
} {
  if (import.meta.env.PROD || process.env.DAILY_DEPLOY_PREVIEW !== 'true') {
    return { entries: [], diagnostics: null };
  }
  return loadPreviewCache();
}
