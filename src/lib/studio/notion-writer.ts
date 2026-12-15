import { resolveNotionCredentials } from '../publishing/notion-credentials.mjs';
import { validateMediaClearance } from './media-studio.ts';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const COMPACT_UUID_RE = /^[a-f0-9]{32}$/i;
const ALLOWED_EDITABLE_KINDS = new Set<EditableKind>(['calendar', 'publication', 'story', 'journal', 'media']);
const ALLOWED_WORKFLOW_STATUSES = new Set([
  'Draft',
  'Needs Review',
  'Approved',
  'Scheduled',
  'Available to Deploy',
  'Deploying',
  'Published',
  'Archived',
  'Failed',
  'Cleared',
  'Private',
]);

function isValidNotionId(id: unknown): id is string {
  return typeof id === 'string' && (UUID_RE.test(id) || COMPACT_UUID_RE.test(id));
}

export type EditableKind = 'calendar' | 'publication' | 'story' | 'journal' | 'media';

export interface WriteBackInput {
  pageId: string;
  kind: EditableKind;
  expectedLastEdited?: string;
  expectedRevision?: number | null;
  title?: string;
  markdown?: string;
  slug?: string;
  dueAt?: string | null;
  status?: string;
  canonical?: string | null;
  notes?: string;
  alt?: string;
  assetUrl?: string | null;
  mediaIds?: string[];
  forceOverwrite?: boolean;
}

export interface WriteBackResult {
  ok: boolean;
  conflict?: boolean;
  statusCode: number;
  error?: string;
  page?: {
    pageId: string;
    lastEdited: string;
    revision: number | null;
    approvedRevision: number | null;
    publicApproval: boolean;
    status: string | null;
    dueAt: string | null;
    title: string;
  };
}

function toRichTextChunks(text: string): Array<{ type: 'text'; text: { content: string } }> {
  if (!text) return [];
  const chunks: Array<{ type: 'text'; text: { content: string } }> = [];
  // Notion rich_text item content limit is 2000 chars
  for (let i = 0; i < text.length; i += 1900) {
    chunks.push({ type: 'text', text: { content: text.slice(i, i + 1900) } });
  }
  return chunks;
}

/**
 * Formats an ISO or YYYY-MM-DDTHH:mm local string into RFC3339 with explicit +05:30 Asia/Kolkata offset.
 */
export function normalizeKolkataDateTime(input: string | null | undefined): string | null {
  if (!input || !input.trim()) return null;
  const trimmed = input.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    return trimmed;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00+05:30`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T09:00:00+05:30`;
  }
  throw new Error(`Invalid date/time format "${trimmed}". Expected YYYY-MM-DDTHH:mm or RFC3339.`);
}

async function notionJson(
  token: string,
  endpoint: string,
  init: RequestInit,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<any> {
  const res = await fetchImpl(`${NOTION_API_BASE}${endpoint}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Notion API ${endpoint} failed (${res.status}): ${txt.slice(0, 240)}`);
  }
  return res.json();
}

function extractSummary(page: any) {
  const p = page.properties || {};
  return {
    pageId: page.id,
    lastEdited: page.last_edited_time,
    revision: typeof p['Revision']?.number === 'number' ? p['Revision'].number : null,
    approvedRevision: typeof p['Approved Revision']?.number === 'number' ? p['Approved Revision'].number : null,
    publicApproval: Boolean(p['Public Approval']?.checkbox),
    status: p['Status']?.select?.name ?? null,
    dueAt: p['Due']?.date?.start ?? null,
    title: (p['Name']?.title || []).map((t: any) => t.plain_text || '').join('').trim(),
  };
}

/**
 * Performs an optimistic-concurrency write-back to Notion with:
 * - Pre-write conflict check (last_edited_time and Revision)
 * - Automatic revision bump + approval invalidation on material edits
 * - Read-back verification after PATCH
 */
export async function updateNotionRecord(
  input: WriteBackInput,
  options: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    devOrigin?: string;
  } = {},
): Promise<WriteBackResult> {
  const { env = process.env, fetchImpl = globalThis.fetch, devOrigin } = options;

  if (!input || typeof input !== 'object') {
    return { ok: false, statusCode: 400, error: 'Request body must be a JSON object' };
  }
  if (!isValidNotionId(input.pageId)) {
    return { ok: false, statusCode: 400, error: 'Invalid Notion pageId' };
  }
  if (!ALLOWED_EDITABLE_KINDS.has(input.kind)) {
    return { ok: false, statusCode: 400, error: `Invalid record kind "${String(input.kind)}"` };
  }
  if (typeof input.status === 'string' && !ALLOWED_WORKFLOW_STATUSES.has(input.status)) {
    return { ok: false, statusCode: 400, error: `Disallowed workflow status "${input.status}"` };
  }
  if (Array.isArray(input.mediaIds) && input.mediaIds.some((id) => !isValidNotionId(id))) {
    return { ok: false, statusCode: 400, error: 'Invalid Notion mediaId in mediaIds' };
  }

  const creds = resolveNotionCredentials({
    allowLocalVault: !(import.meta.env?.PROD === true || env.NODE_ENV === 'production'),
    env,
  });

  if (!creds.token) {
    if (import.meta.env?.DEV && devOrigin && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(devOrigin)) {
      const bridgeSecret = typeof process !== 'undefined' ? process.env?.DD_DEV_BRIDGE_SECRET : undefined;
      const bridgeRes = await fetchImpl(`${devOrigin}/__studio/write`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(bridgeSecret ? { 'X-DD-Bridge-Secret': bridgeSecret } : {}),
        },
        body: JSON.stringify(input),
      });
      return (await bridgeRes.json()) as WriteBackResult;
    }
    return {
      ok: false,
      statusCode: 500,
      error: creds.diagnosticError || 'NOTION_TOKEN is not configured',
    };
  }

  try {
    // 1. Read current state for conflict detection
    const current = await notionJson(creds.token, `/pages/${input.pageId}`, { method: 'GET' }, fetchImpl);
    const currentSummary = extractSummary(current);

    if (!input.forceOverwrite) {
      if (input.expectedLastEdited && currentSummary.lastEdited !== input.expectedLastEdited) {
        return {
          ok: false,
          conflict: true,
          statusCode: 409,
          error: `Conflict: Notion record was modified at ${currentSummary.lastEdited} (expected ${input.expectedLastEdited}).`,
          page: currentSummary,
        };
      }
      if (
        typeof input.expectedRevision === 'number' &&
        currentSummary.revision !== null &&
        currentSummary.revision !== input.expectedRevision
      ) {
        return {
          ok: false,
          conflict: true,
          statusCode: 409,
          error: `Conflict: Notion Revision is now ${currentSummary.revision} (expected ${input.expectedRevision}).`,
          page: currentSummary,
        };
      }
    }

    // 2. Build Notion property patch
    const properties: Record<string, any> = {};
    let isMaterialEdit = false;

    if (typeof input.title === 'string') {
      if (!input.title.trim()) {
        return { ok: false, statusCode: 400, error: 'Title cannot be empty' };
      }
      properties['Name'] = { title: toRichTextChunks(input.title.trim()) };
      if (input.title.trim() !== currentSummary.title) isMaterialEdit = true;
    }

    if (typeof input.markdown === 'string') {
      properties['Markdown'] = { rich_text: toRichTextChunks(input.markdown) };
      isMaterialEdit = true;
    }

    if (typeof input.slug === 'string' && input.kind === 'publication') {
      const slug = input.slug.trim();
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
        return { ok: false, statusCode: 400, error: 'Slug must be lowercase alphanumeric with hyphens' };
      }
      properties['Slug'] = { rich_text: toRichTextChunks(slug) };
      isMaterialEdit = true;
    }

    if (input.dueAt !== undefined && (input.kind === 'calendar' || input.kind === 'publication')) {
      const normalizedDue = normalizeKolkataDateTime(input.dueAt);
      properties['Due'] = normalizedDue ? { date: { start: normalizedDue } } : { date: null };
      if (normalizedDue !== currentSummary.dueAt) isMaterialEdit = true;
    }

    if (input.canonical !== undefined && input.kind === 'calendar') {
      properties['Canonical'] = { url: input.canonical ? input.canonical.trim() : null };
    }

    if (typeof input.notes === 'string' && input.kind === 'journal') {
      properties['Notes'] = { rich_text: toRichTextChunks(input.notes) };
    }

    if (Array.isArray(input.mediaIds) && (input.kind === 'calendar' || input.kind === 'publication')) {
      properties['Media'] = { relation: input.mediaIds.map((id) => ({ id })) };
      isMaterialEdit = true;
    }

    if (input.kind === 'media') {
      if (typeof input.alt === 'string') {
        properties['Alt'] = { rich_text: toRichTextChunks(input.alt.trim()) };
      }
      if (input.assetUrl !== undefined) {
        properties['Asset URL'] = { url: input.assetUrl ? input.assetUrl.trim() : null };
      }
      if (input.status === 'Cleared') {
        const finalAlt = typeof input.alt === 'string' ? input.alt : (current.properties?.['Alt']?.rich_text || []).map((t: any) => t.plain_text || '').join('');
        const finalUrl = input.assetUrl !== undefined ? input.assetUrl : current.properties?.['Asset URL']?.url;
        const clearance = validateMediaClearance(finalUrl, finalAlt);
        if (!clearance.ok) {
          return { ok: false, statusCode: 400, error: clearance.error };
        }
      }
    }

    // 3. Enforce contract v1.0.0 approval invalidation & revision increment on material edits
    if ((input.kind === 'calendar' || input.kind === 'publication') && isMaterialEdit) {
      const nextRev = (currentSummary.revision ?? 0) + 1;
      properties['Revision'] = { number: nextRev };
      properties['Public Approval'] = { checkbox: false };
      properties['Approved Revision'] = { number: null };
      properties['Status'] = { select: { name: 'Draft' } };
    } else if (typeof input.status === 'string' && input.status.trim()) {
      properties['Status'] = { select: { name: input.status.trim() } };
    }

    if (Object.keys(properties).length === 0) {
      return { ok: true, statusCode: 200, page: currentSummary };
    }

    // 4. Execute PATCH and read-back verification
    await notionJson(
      creds.token,
      `/pages/${input.pageId}`,
      { method: 'PATCH', body: JSON.stringify({ properties }) },
      fetchImpl,
    );

    const verified = await notionJson(creds.token, `/pages/${input.pageId}`, { method: 'GET' }, fetchImpl);
    return {
      ok: true,
      statusCode: 200,
      page: extractSummary(verified),
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: 502,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface ApprovalActionInput {
  pageId: string;
  action: 'approve' | 'archive';
  expectedLastEdited?: string;
  expectedRevision?: number | null;
  dueAt?: string | null;
}

/**
 * Explicitly approves a Daily Deploy Publications row for deployment
 * (Public Approval = true, Approved Revision = Revision, Status = Available to Deploy)
 * or archives/unpublishes it (Public Approval = false, Status = Archived).
 */
export async function approveWebsitePublication(
  input: ApprovalActionInput,
  options: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    devOrigin?: string;
  } = {},
): Promise<WriteBackResult> {
  const { env = process.env, fetchImpl = globalThis.fetch, devOrigin } = options;

  if (!input || typeof input !== 'object') {
    return { ok: false, statusCode: 400, error: 'Request body must be a JSON object' };
  }
  if (!isValidNotionId(input.pageId)) {
    return { ok: false, statusCode: 400, error: 'Invalid Notion pageId' };
  }
  if (input.action !== 'approve' && input.action !== 'archive') {
    return { ok: false, statusCode: 400, error: `Invalid approval action "${String((input as any).action)}"` };
  }

  const creds = resolveNotionCredentials({
    allowLocalVault: !(import.meta.env?.PROD === true || env.NODE_ENV === 'production'),
    env,
  });

  if (!creds.token) {
    if (import.meta.env?.DEV && devOrigin && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(devOrigin)) {
      const bridgeSecret = typeof process !== 'undefined' ? process.env?.DD_DEV_BRIDGE_SECRET : undefined;
      const bridgeRes = await fetchImpl(`${devOrigin}/__studio/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(bridgeSecret ? { 'X-DD-Bridge-Secret': bridgeSecret } : {}),
        },
        body: JSON.stringify(input),
      });
      return (await bridgeRes.json()) as WriteBackResult;
    }
    return { ok: false, statusCode: 500, error: creds.diagnosticError || 'NOTION_TOKEN is not configured' };
  }

  try {
    const current = await notionJson(creds.token, `/pages/${input.pageId}`, { method: 'GET' }, fetchImpl);
    const summary = extractSummary(current);
    const props = current.properties || {};

    if (input.expectedLastEdited && summary.lastEdited !== input.expectedLastEdited) {
      return {
        ok: false,
        conflict: true,
        statusCode: 409,
        error: `Conflict: record changed at ${summary.lastEdited}`,
        page: summary,
      };
    }
    if (
      typeof input.expectedRevision === 'number' &&
      summary.revision !== null &&
      summary.revision !== input.expectedRevision
    ) {
      return {
        ok: false,
        conflict: true,
        statusCode: 409,
        error: `Conflict: Notion Revision is now ${summary.revision} (expected ${input.expectedRevision})`,
        page: summary,
      };
    }

    if (input.action === 'archive') {
      await notionJson(
        creds.token,
        `/pages/${input.pageId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            properties: {
              'Public Approval': { checkbox: false },
              'Approved Revision': { number: null },
              Status: { select: { name: 'Archived' } },
            },
          }),
        },
        fetchImpl,
      );
      const verified = await notionJson(creds.token, `/pages/${input.pageId}`, { method: 'GET' }, fetchImpl);
      return { ok: true, statusCode: 200, page: extractSummary(verified) };
    }

    // Validate readiness before allowing approval
    const synthetic = Boolean(props['Synthetic']?.checkbox);
    const slug = (props['Slug']?.rich_text || []).map((t: any) => t.plain_text || '').join('').trim();
    const markdown = (props['Markdown']?.rich_text || []).map((t: any) => t.plain_text || '').join('').trim();
    const developed = props['Developed']?.date?.start ?? null;
    const dueNormalized = input.dueAt !== undefined ? normalizeKolkataDateTime(input.dueAt) : summary.dueAt;

    if (synthetic) {
      return { ok: false, statusCode: 400, error: 'Cannot approve synthetic record for publication' };
    }
    if (!summary.title || !slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
      return { ok: false, statusCode: 400, error: 'Valid non-empty title and slug are required before approval' };
    }
    if (!markdown) {
      return { ok: false, statusCode: 400, error: 'Markdown content cannot be empty' };
    }
    if (!developed || !dueNormalized) {
      return { ok: false, statusCode: 400, error: 'Both Developed and Due timestamps are required before approval' };
    }
    if (typeof summary.revision !== 'number' || summary.revision < 1) {
      return { ok: false, statusCode: 400, error: 'Revision must be >= 1' };
    }

    const patchProps: Record<string, any> = {
      'Public Approval': { checkbox: true },
      'Approved Revision': { number: summary.revision },
      Status: { select: { name: 'Available to Deploy' } },
    };
    if (input.dueAt !== undefined) {
      patchProps['Due'] = { date: { start: dueNormalized } };
    }

    await notionJson(
      creds.token,
      `/pages/${input.pageId}`,
      { method: 'PATCH', body: JSON.stringify({ properties: patchProps }) },
      fetchImpl,
    );

    const verified = await notionJson(creds.token, `/pages/${input.pageId}`, { method: 'GET' }, fetchImpl);
    return { ok: true, statusCode: 200, page: extractSummary(verified) };
  } catch (err) {
    return {
      ok: false,
      statusCode: 502,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface ProjectToggleInput {
  pageId: string;
  publicApproval: boolean;
  expectedLastEdited?: string;
}

/**
 * Toggles a Notion Project's Public Approval checkbox for public /projects/ visibility.
 */
export async function toggleProjectVisibility(
  input: ProjectToggleInput,
  options: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<WriteBackResult> {
  const { env = process.env, fetchImpl = globalThis.fetch } = options;

  if (!input || typeof input !== 'object') {
    return { ok: false, statusCode: 400, error: 'Request body must be a JSON object' };
  }
  if (!isValidNotionId(input.pageId)) {
    return { ok: false, statusCode: 400, error: 'Invalid Notion pageId' };
  }
  if (typeof input.publicApproval !== 'boolean') {
    return { ok: false, statusCode: 400, error: 'publicApproval must be a boolean' };
  }

  const creds = resolveNotionCredentials({
    allowLocalVault: !(import.meta.env?.PROD === true || env.NODE_ENV === 'production'),
    env,
  });

  if (!creds.token) {
    return { ok: false, statusCode: 500, error: creds.diagnosticError || 'NOTION_TOKEN is not configured' };
  }

  try {
    const current = await notionJson(creds.token, `/pages/${input.pageId}`, { method: 'GET' }, fetchImpl);
    const summary = extractSummary(current);
    if (input.expectedLastEdited && summary.lastEdited !== input.expectedLastEdited) {
      return {
        ok: false,
        conflict: true,
        statusCode: 409,
        error: `Conflict: project record changed at ${summary.lastEdited}`,
        page: summary,
      };
    }

    await notionJson(
      creds.token,
      `/pages/${input.pageId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          properties: {
            'Public Approval': { checkbox: input.publicApproval },
          },
        }),
      },
      fetchImpl,
    );

    const verified = await notionJson(creds.token, `/pages/${input.pageId}`, { method: 'GET' }, fetchImpl);
    return { ok: true, statusCode: 200, page: extractSummary(verified) };
  } catch (err) {
    return {
      ok: false,
      statusCode: 502,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Neutralizes CSV spreadsheet formula injection (=, +, -, @) and escapes quotes.
 */
export function toSafeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replaceAll('"', '""')}"`;
}
