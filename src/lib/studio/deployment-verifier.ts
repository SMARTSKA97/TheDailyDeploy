import crypto from 'node:crypto';

export interface DeploymentManifestEntry {
  id: string;
  slug: string;
  route: string;
  revision: number;
  contentHash: string;
  mediaCount?: number;
  publishedAt?: string | null;
}

export interface DeploymentManifest {
  version: string;
  generatedAt: string;
  entries: DeploymentManifestEntry[];
}

export interface VerifyDeploymentResult {
  status: 'verified' | 'pending' | 'mismatch';
  verifiedUrl?: string;
  reason?: string;
  matchedEntry?: DeploymentManifestEntry;
}

export function resolveExpectedRoute(payload: {
  slug?: string;
  route?: string;
  contentKind?: string;
}): string | null {
  if (payload.route && payload.route.startsWith('/')) {
    return payload.route.endsWith('/') ? payload.route : `${payload.route}/`;
  }
  const slug = (payload.slug || '').trim();
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return null;
  if (payload.contentKind === 'article') return `/articles/${slug}/`;
  return `/journal/${slug}/`;
}

/**
 * Verifies a live website deployment using exact identity metadata from
 * `/deployment-manifest.json` (`slug`, `revision`, SHA-256 `contentHash`, and
 * optional `stableId`), plus an HTTP 200 check on the resolved public route.
 * Prevents older deployed articles with an identical title from falsely confirming
 * a newer revision.
 */
export async function verifyDeployedWebsitePublication(
  input: {
    siteUrl: string;
    slug: string;
    stableId?: string | null;
    contentRevision: number;
    markdown: string;
    route?: string;
    contentKind?: string;
    expectedMediaCount?: number;
  },
  options: { fetchImpl?: typeof fetch } = {}
): Promise<VerifyDeploymentResult> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const siteUrl = (input.siteUrl || '').trim().replace(/\/+$/, '');
  if (!siteUrl || !/^https:\/\//i.test(siteUrl)) {
    return { status: 'pending', reason: 'SITE_URL must be configured as an HTTPS origin' };
  }

  const slug = (input.slug || '').trim();
  if (!slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
    return { status: 'mismatch', reason: 'Invalid or missing slug' };
  }

  const manifestUrl = `${siteUrl}/deployment-manifest.json`;
  let manifestRes: Response;
  try {
    manifestRes = await fetchImpl(manifestUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  } catch (err) {
    return {
      status: 'pending',
      reason: `Failed to fetch deployment manifest: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!manifestRes.ok) {
    return { status: 'pending', reason: `Deployment manifest returned HTTP ${manifestRes.status}` };
  }

  let manifest: DeploymentManifest;
  try {
    manifest = (await manifestRes.json()) as DeploymentManifest;
  } catch {
    return { status: 'pending', reason: 'Deployment manifest is not valid JSON' };
  }

  const entries = Array.isArray(manifest.entries) ? manifest.entries : [];
  const matched = entries.find((e) => e.slug === slug);
  if (!matched) {
    return { status: 'pending', reason: `Slug "${slug}" is not yet present in deployment-manifest.json` };
  }

  if (input.stableId && matched.id && matched.id !== input.stableId) {
    return {
      status: 'mismatch',
      reason: `Stable ID mismatch in manifest (live "${matched.id}", expected "${input.stableId}")`,
    };
  }
  if (matched.revision !== input.contentRevision) {
    return {
      status: 'pending',
      reason: `Live revision is ${matched.revision}, awaiting revision ${input.contentRevision}`,
    };
  }

  const expectedHash = crypto.createHash('sha256').update(input.markdown, 'utf8').digest('hex');
  if (matched.contentHash !== expectedHash) {
    return {
      status: 'mismatch',
      reason: `Content hash mismatch for rev ${input.contentRevision} (live content differs from approved markdown)`,
    };
  }

  if (
    typeof input.expectedMediaCount === 'number' &&
    typeof matched.mediaCount === 'number' &&
    matched.mediaCount < input.expectedMediaCount
  ) {
    return {
      status: 'pending',
      reason: `Live media count (${matched.mediaCount}) is less than expected (${input.expectedMediaCount})`,
    };
  }

  const route = matched.route || resolveExpectedRoute({ slug, route: input.route, contentKind: input.contentKind }) || `/journal/${slug}/`;
  const expectedUrl = `${siteUrl}${route.startsWith('/') ? route : `/${route}`}`;

  let pageRes: Response;
  try {
    pageRes = await fetchImpl(expectedUrl, { method: 'GET' });
  } catch (err) {
    return {
      status: 'pending',
      reason: `Failed to fetch live route ${expectedUrl}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!pageRes.ok) {
    return { status: 'pending', reason: `Live route ${expectedUrl} returned HTTP ${pageRes.status}` };
  }

  return {
    status: 'verified',
    verifiedUrl: expectedUrl,
    matchedEntry: matched,
  };
}
