import crypto from 'node:crypto';
import { SUPPORTED_CONTRACT_VERSION, validateMediaUrl } from './contract.mjs';

export function computeCandidateSnapshotHash(candidate) {
  const canonical = {
    version: candidate?.version ?? null,
    id: candidate?.id ?? null,
    revision: candidate?.revision ?? null,
    slug: candidate?.slug ?? null,
    title: candidate?.title ?? null,
    markdown: candidate?.markdown ?? null,
    developedAt: candidate?.developedAt ?? null,
    dueAt: candidate?.dueAt ?? null,
    platform: candidate?.platform ?? null,
    media: Array.isArray(candidate?.media)
      ? candidate.media.map((m) => ({ id: m.id, url: m.url, alt: m.alt }))
      : [],
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';

function getRichTextPlain(prop) {
  if (!prop || prop.type !== 'rich_text' || !Array.isArray(prop.rich_text)) return '';
  return prop.rich_text.map((part) => part.plain_text || '').join('');
}

function getTitlePlain(prop) {
  if (!prop || prop.type !== 'title' || !Array.isArray(prop.title)) return '';
  return prop.title.map((part) => part.plain_text || '').join('');
}

function getSelectName(prop) {
  if (!prop || prop.type !== 'select' || !prop.select) return null;
  return prop.select.name ?? null;
}

function getNumberValue(prop) {
  if (!prop || prop.type !== 'number') return null;
  return typeof prop.number === 'number' ? prop.number : null;
}

function getCheckboxValue(prop) {
  if (!prop || prop.type !== 'checkbox') return false;
  return Boolean(prop.checkbox);
}

function getDateStart(prop) {
  if (!prop || prop.type !== 'date' || !prop.date) return null;
  return prop.date.start ?? null;
}

function getRelationIds(prop) {
  if (!prop || prop.type !== 'relation' || !Array.isArray(prop.relation)) return [];
  return prop.relation.map((r) => r.id).filter(Boolean);
}

export class NotionPublisherClient {
  /**
   * @param {{
   *   token: string,
   *   publicationsDbId: string,
   *   fetchImpl?: typeof fetch
   * }} config
   */
  constructor({ token, publicationsDbId, fetchImpl = globalThis.fetch }) {
    if (!token) throw new Error('NOTION_TOKEN is required for live Notion client');
    if (!publicationsDbId) throw new Error('NOTION_PUBLICATIONS_DB_ID is required');
    this.token = token;
    this.publicationsDbId = publicationsDbId;
    this.fetchImpl = fetchImpl;
  }

  async request(endpoint, options = {}, attempt = 0) {
    const res = await this.fetchImpl(`${NOTION_API_BASE}${endpoint}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Notion-Version': NOTION_VERSION,
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    if ((res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) && attempt < 3) {
      const retryAfterSec = Number(res.headers?.get?.('retry-after') || '0');
      const delayMs = retryAfterSec > 0 ? Math.min(retryAfterSec * 1000, 10000) : 250 * 2 ** attempt;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return this.request(endpoint, options, attempt + 1);
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Notion API ${endpoint} failed (${res.status}): ${body.slice(0, 300)}`);
    }
    return res.json();
  }

  async getPage(pageId) {
    return this.request(`/pages/${pageId}`, { method: 'GET' });
  }

  /**
   * Queries Daily Deploy Publications for rows in Available to Deploy (or Archived for unpublishing).
   */
  async queryPublicationsByStatus(status) {
    const results = [];
    let startCursor;

    do {
      const payload = {
        filter: {
          property: 'Status',
          select: { equals: status },
        },
        page_size: 50,
        ...(startCursor ? { start_cursor: startCursor } : {}),
      };
      const data = await this.request(`/databases/${this.publicationsDbId}/query`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      results.push(...(data.results || []));
      startCursor = data.has_more ? data.next_cursor : undefined;
    } while (startCursor);

    return results;
  }

  /**
   * Queries all Daily Deploy Publications rows (paginated) for diagnostics and private local preview.
   */
  async queryAllPublications() {
    const results = [];
    let startCursor;

    do {
      const payload = {
        page_size: 50,
        ...(startCursor ? { start_cursor: startCursor } : {}),
      };
      const data = await this.request(`/databases/${this.publicationsDbId}/query`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      results.push(...(data.results || []));
      startCursor = data.has_more ? data.next_cursor : undefined;
    } while (startCursor);

    return results;
  }

  /**
   * Inspects all linked Media Library relations for diagnostics & preview placeholders.
   */
  async inspectPublicationMedia(page) {
    const props = page.properties || {};
    const mediaIds = getRelationIds(props['Media']);
    const inspected = [];

    for (const mediaPageId of mediaIds) {
      const mediaPage = await this.getPage(mediaPageId);
      const mp = mediaPage.properties || {};
      const status = getSelectName(mp['Status']) || 'Unknown';
      const synthetic = getCheckboxValue(mp['Synthetic']);
      const url = mp['Asset URL']?.url || '';
      const alt = getRichTextPlain(mp['Alt']).trim();
      const id = getRichTextPlain(mp['Stable ID']).trim();
      const urlCheck = url ? validateMediaUrl(url) : { valid: false, reason: 'Missing Asset URL' };

      inspected.push({
        id: id || mediaPageId,
        status,
        synthetic,
        url,
        alt,
        accessibleForProd: status === 'Cleared' && !synthetic && urlCheck.valid,
        reason:
          status !== 'Cleared'
            ? `Media status is "${status}" (must be Cleared)`
            : synthetic
              ? 'Media record is synthetic'
              : urlCheck.valid
                ? null
                : urlCheck.reason,
      });
    }

    return inspected;
  }

  /**
   * Maps a Notion Daily Deploy Publications page into a contract v1.0.0 candidate object.
   * Resolves single Entry (Content Calendar) and ordered Cleared non-synthetic Media Library records.
   */
  async mapPublicationPageToCandidate(page) {
    const props = page.properties || {};

    // Resolve single Entry -> Platform (reject archived or synthetic calendar entries)
    const entryIds = getRelationIds(props['Entry']);
    let platform = null;
    if (entryIds.length === 1) {
      const entryPage = await this.getPage(entryIds[0]);
      const entrySynthetic = getCheckboxValue(entryPage.properties?.['Synthetic']);
      if (!entryPage.archived && !entrySynthetic) {
        platform = getSelectName(entryPage.properties?.['Platform']);
      }
    }

    // Resolve Media relations in order (only Cleared, non-synthetic)
    const mediaIds = getRelationIds(props['Media']);
    const media = [];
    for (const mediaPageId of mediaIds) {
      const mediaPage = await this.getPage(mediaPageId);
      const mp = mediaPage.properties || {};
      const status = getSelectName(mp['Status']);
      const synthetic = getCheckboxValue(mp['Synthetic']);
      if (status !== 'Cleared' || synthetic) {
        continue;
      }
      media.push({
        id: getRichTextPlain(mp['Stable ID']).trim(),
        url: mp['Asset URL']?.url || '',
        alt: getRichTextPlain(mp['Alt']).trim(),
      });
    }

    return {
      notionPageId: page.id,
      candidate: {
        version: SUPPORTED_CONTRACT_VERSION,
        id: getRichTextPlain(props['Stable ID']).trim(),
        revision: getNumberValue(props['Revision']),
        slug: getRichTextPlain(props['Slug']).trim(),
        title: getTitlePlain(props['Name']).trim(),
        markdown: getRichTextPlain(props['Markdown']),
        developedAt: getDateStart(props['Developed']),
        media,
        platform,
        status: getSelectName(props['Status']),
        publicApproval: getCheckboxValue(props['Public Approval']),
        approvedRevision: getNumberValue(props['Approved Revision']),
        synthetic: getCheckboxValue(props['Synthetic']),
        dueAt: getDateStart(props['Due']),
        deployedAt: getDateStart(props['Deployed']),
        publishedAt: getDateStart(props['Published']),
      },
    };
  }

  /**
   * Rechecks the Notion row and all linked dependencies immediately before claiming,
   * then transitions Available to Deploy -> Deploying.
   */
  async recheckAndClaim(pageId, expectedRevision, expectedSnapshotHash = null, now = new Date()) {
    const fresh = await this.getPage(pageId);
    const props = fresh.properties || {};
    const status = getSelectName(props['Status']);
    const publicApproval = getCheckboxValue(props['Public Approval']);
    const synthetic = getCheckboxValue(props['Synthetic']);
    const revision = getNumberValue(props['Revision']);
    const approvedRevision = getNumberValue(props['Approved Revision']);

    if (
      status !== 'Available to Deploy' ||
      !publicApproval ||
      synthetic ||
      revision !== expectedRevision ||
      approvedRevision !== expectedRevision
    ) {
      return { claimed: false, reason: 'Pre-claim recheck failed (state or approval changed)' };
    }

    if (expectedSnapshotHash) {
      const remapped = await this.mapPublicationPageToCandidate(fresh);
      const dueMs = remapped.candidate.dueAt ? Date.parse(remapped.candidate.dueAt) : Number.NaN;
      if (Number.isNaN(dueMs) || dueMs > now.getTime()) {
        return { claimed: false, reason: 'Pre-claim recheck failed (publication is not due)' };
      }
      const freshHash = computeCandidateSnapshotHash(remapped.candidate);
      if (freshHash !== expectedSnapshotHash) {
        return { claimed: false, reason: 'Pre-claim recheck failed (content or linked media snapshot changed)' };
      }
    }

    await this.request(`/pages/${pageId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        properties: {
          Status: { select: { name: 'Deploying' } },
        },
      }),
    });

    return { claimed: true };
  }

  /**
   * Transitions Deploying -> Published and sets Deployed and Published timestamps after live verification.
   */
  async markPublished(pageId, deployedAtIso, publishedAtIso) {
    await this.request(`/pages/${pageId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        properties: {
          Status: { select: { name: 'Published' } },
          Deployed: { date: { start: deployedAtIso } },
          Published: { date: { start: publishedAtIso } },
        },
      }),
    });
  }

  /**
   * Transitions Deploying -> Failed so human review can return it to Needs Review.
   */
  async markFailed(pageId) {
    await this.request(`/pages/${pageId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        properties: {
          Status: { select: { name: 'Failed' } },
        },
      }),
    });
  }
}
