import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCandidate } from './contract.mjs';
import { sanitizeMarkdownToHtml, estimateReadingTimeMinutes } from './sanitizer.mjs';
import { NotionPublisherClient } from './notion-client.mjs';
import { resolveNotionCredentials, discoverPublicationsDbId } from './notion-credentials.mjs';

const __dirname = import.meta.url ? path.dirname(fileURLToPath(import.meta.url)) : '';
const ROOT_DIR = __dirname ? path.resolve(__dirname, '..', '..', '..') : process.cwd();
export const DEFAULT_PREVIEW_CACHE_DIR = path.join(ROOT_DIR, '.preview-cache');
export const DEFAULT_PREVIEW_TTL_MS = 60_000;

export function getPreviewPaths(cacheDir = DEFAULT_PREVIEW_CACHE_DIR) {
  return {
    cacheDir,
    previewPath: path.join(cacheDir, 'notion-preview.json'),
    diagnosticsPath: path.join(cacheDir, 'diagnostics.json'),
  };
}

export function loadPreviewCache(cacheDir = DEFAULT_PREVIEW_CACHE_DIR) {
  const { previewPath, diagnosticsPath } = getPreviewPaths(cacheDir);
  const entries = fs.existsSync(previewPath)
    ? JSON.parse(fs.readFileSync(previewPath, 'utf8')).entries || []
    : [];
  const diagnostics = fs.existsSync(diagnosticsPath)
    ? JSON.parse(fs.readFileSync(diagnosticsPath, 'utf8'))
    : null;
  return { entries, diagnostics };
}

export function isPreviewCacheFresh(cacheDir = DEFAULT_PREVIEW_CACHE_DIR, ttlMs = DEFAULT_PREVIEW_TTL_MS, now = new Date()) {
  const { diagnostics } = loadPreviewCache(cacheDir);
  if (!diagnostics?.lastSyncedAt || diagnostics.notionConnectivity !== 'connected') {
    return false;
  }
  const ageMs = now.getTime() - Date.parse(diagnostics.lastSyncedAt);
  return ageMs >= 0 && ageMs < ttlMs;
}

/**
 * Synchronizes Notion Daily Deploy Publications into the private local preview cache.
 * - Never mutates Notion status or approvals.
 * - Never writes to data/publications/ or dist/.
 * - Hides synthetic records by default.
 * - Never silently falls back to mock content on failure.
 */
export async function syncPreviewFromNotion(options = {}) {
  const {
    cacheDir = DEFAULT_PREVIEW_CACHE_DIR,
    force = false,
    ttlMs = DEFAULT_PREVIEW_TTL_MS,
    includeSynthetic = false,
    now = new Date(),
    clientOverride = null,
    fetchImpl = globalThis.fetch,
  } = options;

  if (!force && isPreviewCacheFresh(cacheDir, ttlMs, now)) {
    return loadPreviewCache(cacheDir);
  }

  const { previewPath, diagnosticsPath } = getPreviewPaths(cacheDir);
  fs.mkdirSync(cacheDir, { recursive: true });

  const diagnostics = {
    mode: 'private-local-preview',
    notionConnectivity: 'error',
    credentialSource: 'none',
    publicationsDbResolved: false,
    lastSyncedAt: now.toISOString(),
    error: null,
    counts: {
      totalRetrieved: 0,
      draft: 0,
      needsReview: 0,
      availableToDeploy: 0,
      scheduledFuture: 0,
      published: 0,
      syntheticHidden: 0,
      eligibleForProd: 0,
      rejectedForProd: 0,
    },
    mediaSummary: {
      totalRelations: 0,
      cleared: 0,
      inaccessibleOrPrivate: 0,
    },
    records: [],
  };

  try {
    let client = clientOverride;
    if (!client) {
      const creds = resolveNotionCredentials({ allowLocalVault: true });
      diagnostics.credentialSource = creds.source;
      if (!creds.token) {
        throw new Error(
          creds.diagnosticError || 'NOTION_TOKEN is not configured in .env, environment, or local vault',
        );
      }
      const dbId =
        creds.publicationsDbId ||
        (creds.parentPageId ? await discoverPublicationsDbId(creds.token, creds.parentPageId, fetchImpl) : null);
      if (!dbId) {
        throw new Error('Neither NOTION_PUBLICATIONS_DB_ID nor NOTION_PARENT_PAGE_ID is configured');
      }
      diagnostics.publicationsDbResolved = true;
      client = new NotionPublisherClient({ token: creds.token, publicationsDbId: dbId, fetchImpl });
    } else {
      diagnostics.credentialSource = 'injected-client';
      diagnostics.publicationsDbResolved = true;
    }

    const pages = await client.queryAllPublications();
    diagnostics.notionConnectivity = 'connected';
    diagnostics.counts.totalRetrieved = pages.length;

    const previewEntries = [];

    for (const page of pages) {
      const mapped = await client.mapPublicationPageToCandidate(page);
      const c = mapped.candidate;
      const mediaInspected = await client.inspectPublicationMedia(page);

      if (c.synthetic && !includeSynthetic) {
        diagnostics.counts.syntheticHidden++;
        diagnostics.records.push({
          id: c.id || page.id,
          slug: c.slug || '(no-slug)',
          title: c.title || '(untitled)',
          status: c.status,
          synthetic: true,
          hiddenInPreview: true,
          eligibleForProd: false,
          rejectionReasons: ['Synthetic record hidden by default'],
        });
        continue;
      }

      if (c.status === 'Draft') diagnostics.counts.draft++;
      else if (c.status === 'Needs Review') diagnostics.counts.needsReview++;
      else if (c.status === 'Available to Deploy') diagnostics.counts.availableToDeploy++;
      else if (c.status === 'Published') diagnostics.counts.published++;

      if (c.dueAt && Date.parse(c.dueAt) > now.getTime()) {
        diagnostics.counts.scheduledFuture++;
      }

      const val = validateCandidate(c, { now });
      if (val.valid) diagnostics.counts.eligibleForProd++;
      else diagnostics.counts.rejectedForProd++;

      for (const m of mediaInspected) {
        diagnostics.mediaSummary.totalRelations++;
        if (m.accessibleForProd) diagnostics.mediaSummary.cleared++;
        else diagnostics.mediaSummary.inaccessibleOrPrivate++;
      }

      const mediaPlaceholders = mediaInspected.filter((m) => !m.accessibleForProd);
      const fallbackSlug = c.slug || `draft-${(c.id || page.id).slice(0, 8)}`;

      previewEntries.push({
        id: c.id || page.id,
        slug: fallbackSlug,
        title: c.title || 'Untitled Draft',
        status: c.status || 'Draft',
        platform: c.platform,
        revision: c.revision,
        approvedRevision: c.approvedRevision,
        publicApproval: c.publicApproval,
        synthetic: c.synthetic,
        developedAt: c.developedAt || page.created_time || now.toISOString(),
        dueAt: c.dueAt,
        markdown: c.markdown || '',
        html: sanitizeMarkdownToHtml(c.markdown || '*No Markdown body yet.*'),
        readingTimeMinutes: estimateReadingTimeMinutes(c.markdown || ''),
        media: c.media || [],
        mediaPlaceholders,
        eligibleForProd: val.valid,
        validationWarnings: val.errors,
      });

      diagnostics.records.push({
        id: c.id || page.id,
        slug: fallbackSlug,
        title: c.title || 'Untitled Draft',
        status: c.status || 'Draft',
        platform: c.platform,
        revision: c.revision,
        approvedRevision: c.approvedRevision,
        publicApproval: c.publicApproval,
        dueAt: c.dueAt,
        synthetic: c.synthetic,
        hiddenInPreview: false,
        eligibleForProd: val.valid,
        rejectionReasons: val.errors,
        mediaCount: mediaInspected.length,
        inaccessibleMediaCount: mediaPlaceholders.length,
      });
    }

    previewEntries.sort((a, b) => Date.parse(b.developedAt) - Date.parse(a.developedAt));

    fs.writeFileSync(
      previewPath,
      `${JSON.stringify({ updatedAt: now.toISOString(), entries: previewEntries }, null, 2)}\n`,
      'utf8',
    );
    fs.writeFileSync(diagnosticsPath, `${JSON.stringify(diagnostics, null, 2)}\n`, 'utf8');

    return { entries: previewEntries, diagnostics };
  } catch (err) {
    diagnostics.error = err instanceof Error ? err.message : String(err);
    fs.writeFileSync(diagnosticsPath, `${JSON.stringify(diagnostics, null, 2)}\n`, 'utf8');
    const existing = fs.existsSync(previewPath)
      ? JSON.parse(fs.readFileSync(previewPath, 'utf8')).entries || []
      : [];
    return { entries: existing, diagnostics };
  }
}
