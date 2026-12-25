import crypto from 'node:crypto';
import { resolveNotionCredentials } from '../publishing/notion-credentials.mjs';
import { normalizeKolkataDateTime } from './notion-writer.ts';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const NOTION_ID_RE = /^[a-f0-9-]{32,36}$/i;

export type CreatableContentKind =
  | 'article'
  | 'journal'
  | 'story'
  | 'tutorial'
  | 'release-note'
  | 'social-post';

export type NotionEditorKind = 'publication' | 'journal' | 'story' | 'calendar';

export type NotionDatabaseTitle =
  | 'Projects'
  | 'Development Journal'
  | 'Engineering Stories'
  | 'Content Calendar'
  | 'Daily Deploy Publications'
  | 'Media Library'
  | 'Analytics';

const ALLOWED_KINDS = new Set<CreatableContentKind>([
  'article',
  'journal',
  'story',
  'tutorial',
  'release-note',
  'social-post',
]);

const ALLOWED_SOCIAL_PLATFORMS = new Set([
  'LinkedIn',
  'X',
  'Facebook',
  'DEV Community',
  'Hashnode',
  'Reddit',
  'Daily Deploy',
]);

export const KIND_TO_EDITOR_KIND: Record<CreatableContentKind, NotionEditorKind> = {
  article: 'publication',
  tutorial: 'publication',
  'release-note': 'publication',
  journal: 'journal',
  story: 'story',
  'social-post': 'calendar',
};

export const KIND_TO_DATABASE_TITLE: Record<CreatableContentKind, NotionDatabaseTitle> = {
  article: 'Daily Deploy Publications',
  tutorial: 'Daily Deploy Publications',
  'release-note': 'Daily Deploy Publications',
  journal: 'Development Journal',
  story: 'Engineering Stories',
  'social-post': 'Content Calendar',
};

export interface CreateContentInput {
  kind: CreatableContentKind;
  title: string;
  slug?: string;
  markdown: string;
  dueAt?: string | null;
  projectPageId?: string | null;
  journalPageId?: string | null;
  storyPageId?: string | null;
  calendarEntryPageId?: string | null;
  mediaIds?: string[];
  platform?: string | null;
  canonical?: string | null;
  stableId?: string | null;
  idempotencyKey?: string | null;
  autoCreateCalendarEntry?: boolean;
}

export interface CreateContentResult {
  ok: boolean;
  statusCode: number;
  error?: string;
  pageId?: string;
  calendarEntryPageId?: string | null;
  stableId?: string;
  slug?: string | null;
  contentKind?: CreatableContentKind;
  editorKind?: NotionEditorKind;
  editorUrl?: string;
  deduplicated?: boolean;
  verified?: boolean;
  payload?: Record<string, unknown>;
}

export function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

export function resolveEditorKind(kind: CreatableContentKind): NotionEditorKind {
  return KIND_TO_EDITOR_KIND[kind];
}

export function buildEditorRedirectUrl(pageId: string, kind: CreatableContentKind): string {
  const editorKind = resolveEditorKind(kind);
  return `/studio/editor/${encodeURIComponent(pageId)}/?kind=${encodeURIComponent(editorKind)}`;
}

function toRichTextChunks(text: string): Array<{ type: 'text'; text: { content: string } }> {
  if (!text) return [];
  const chunks: Array<{ type: 'text'; text: { content: string } }> = [];
  for (let i = 0; i < text.length; i += 1900) {
    chunks.push({ type: 'text', text: { content: text.slice(i, i + 1900) } });
  }
  return chunks;
}

function filterValidIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  return ids
    .map((id) => (typeof id === 'string' ? id.trim() : ''))
    .filter((id) => NOTION_ID_RE.test(id));
}

function resolveStableId(input: CreateContentInput): string {
  if (isValidUuid(input.stableId)) {
    return input.stableId.trim().toLowerCase();
  }
  if (isValidUuid(input.idempotencyKey)) {
    return input.idempotencyKey.trim().toLowerCase();
  }
  return crypto.randomUUID();
}

/**
 * Validates and builds a database-specific Notion page-creation payload strictly aligned
 * with contract/databases.json (v1.0.0) and contract/candidate.schema.json (UUID Stable ID).
 */
export function buildNotionCreatePayload(
  databaseId: string,
  input: CreateContentInput
):
  | {
      ok: true;
      stableId: string;
      slug: string | null;
      editorKind: NotionEditorKind;
      databaseTitle: NotionDatabaseTitle;
      body: Record<string, unknown>;
    }
  | { ok: false; error: string } {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Invalid request body' };
  if (!ALLOWED_KINDS.has(input.kind)) {
    return { ok: false, error: `Unsupported content kind "${String(input.kind)}"` };
  }
  const title = (input.title || '').trim();
  if (!title) return { ok: false, error: 'Title is required' };
  const markdown = (input.markdown || '').trim();
  if (!markdown) return { ok: false, error: 'Content body is required' };

  const editorKind = resolveEditorKind(input.kind);
  const databaseTitle = KIND_TO_DATABASE_TITLE[input.kind];
  const stableId = resolveStableId(input);
  const nowIso = new Date().toISOString();

  let normalizedDue: string | null = null;
  if (input.dueAt) {
    try {
      normalizedDue = normalizeKolkataDateTime(input.dueAt);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid dueAt timestamp' };
    }
  }

  const mediaIds = filterValidIds(input.mediaIds);

  // Base properties shared across all 4 databases in contract/databases.json
  const baseProperties: Record<string, unknown> = {
    Name: { title: toRichTextChunks(title) },
    'Stable ID': { rich_text: toRichTextChunks(stableId) },
    Revision: { number: 1 },
    Synthetic: { checkbox: false },
  };

  if (editorKind === 'journal') {
    const properties: Record<string, unknown> = {
      ...baseProperties,
      Developed: { date: { start: nowIso } },
      Notes: { rich_text: toRichTextChunks(markdown) },
      Status: { select: { name: 'Backlog' } },
    };
    if (input.projectPageId && NOTION_ID_RE.test(input.projectPageId.trim())) {
      properties['Project'] = { relation: [{ id: input.projectPageId.trim() }] };
    }
    return {
      ok: true,
      stableId,
      slug: null,
      editorKind,
      databaseTitle,
      body: { parent: { database_id: databaseId }, properties },
    };
  }

  if (editorKind === 'story') {
    const properties: Record<string, unknown> = {
      ...baseProperties,
      Markdown: { rich_text: toRichTextChunks(markdown) },
      Status: { select: { name: 'Draft' } },
    };
    if (input.journalPageId && NOTION_ID_RE.test(input.journalPageId.trim())) {
      properties['Journal'] = { relation: [{ id: input.journalPageId.trim() }] };
    }
    return {
      ok: true,
      stableId,
      slug: null,
      editorKind,
      databaseTitle,
      body: { parent: { database_id: databaseId }, properties },
    };
  }

  if (editorKind === 'calendar') {
    const platform = (input.platform || '').trim();
    if (!platform || !ALLOWED_SOCIAL_PLATFORMS.has(platform)) {
      return {
        ok: false,
        error: `Valid Platform is required for Content Calendar entries (${Array.from(ALLOWED_SOCIAL_PLATFORMS).join(', ')})`,
      };
    }
    const properties: Record<string, unknown> = {
      ...baseProperties,
      Platform: { select: { name: platform } },
      Status: { select: { name: 'Draft' } },
      Markdown: { rich_text: toRichTextChunks(markdown) },
      'Public Approval': { checkbox: false },
    };
    if (normalizedDue) properties['Due'] = { date: { start: normalizedDue } };
    if (input.canonical && input.canonical.trim()) {
      properties['Canonical'] = { url: input.canonical.trim() };
    }
    if (input.storyPageId && NOTION_ID_RE.test(input.storyPageId.trim())) {
      properties['Story'] = { relation: [{ id: input.storyPageId.trim() }] };
    }
    if (mediaIds.length > 0) {
      properties['Media'] = { relation: mediaIds.map((id) => ({ id })) };
    }
    return {
      ok: true,
      stableId,
      slug: null,
      editorKind,
      databaseTitle,
      body: { parent: { database_id: databaseId }, properties },
    };
  }

  // Daily Deploy Publications (article, tutorial, release-note)
  const slug = (input.slug?.trim() || slugifyTitle(title)).toLowerCase();
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
    return { ok: false, error: 'Slug must be lowercase alphanumeric with hyphens' };
  }
  const properties: Record<string, unknown> = {
    ...baseProperties,
    Slug: { rich_text: toRichTextChunks(slug) },
    Markdown: { rich_text: toRichTextChunks(markdown) },
    Status: { select: { name: 'Draft' } },
    'Public Approval': { checkbox: false },
    Developed: { date: { start: nowIso } },
  };
  if (normalizedDue) properties['Due'] = { date: { start: normalizedDue } };
  if (input.calendarEntryPageId && NOTION_ID_RE.test(input.calendarEntryPageId.trim())) {
    properties['Entry'] = { relation: [{ id: input.calendarEntryPageId.trim() }] };
  }
  if (mediaIds.length > 0) {
    properties['Media'] = { relation: mediaIds.map((id) => ({ id })) };
  }

  return {
    ok: true,
    stableId,
    slug,
    editorKind,
    databaseTitle,
    body: { parent: { database_id: databaseId }, properties },
  };
}

const DB_ENV_MAP: Record<NotionDatabaseTitle, string> = {
  Projects: 'NOTION_PROJECTS_DB_ID',
  'Development Journal': 'NOTION_JOURNAL_DB_ID',
  'Engineering Stories': 'NOTION_STORIES_DB_ID',
  'Content Calendar': 'NOTION_CALENDAR_DB_ID',
  'Daily Deploy Publications': 'NOTION_PUBLICATIONS_DB_ID',
  'Media Library': 'NOTION_MEDIA_DB_ID',
  Analytics: 'NOTION_ANALYTICS_DB_ID',
};

export async function discoverNotionDatabases(
  token: string,
  parentPageId: string,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<Partial<Record<NotionDatabaseTitle, string>>> {
  const discovered: Partial<Record<NotionDatabaseTitle, string>> = {};
  let cursor: string | undefined;
  do {
    const qs = cursor ? `?page_size=100&start_cursor=${encodeURIComponent(cursor)}` : '?page_size=100';
    const res = await fetchImpl(`${NOTION_API_BASE}/blocks/${parentPageId}/children${qs}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Notion-Version': NOTION_VERSION,
      },
    });
    if (!res.ok) {
      throw new Error(`Notion parent page discovery failed (${res.status})`);
    }
    const data = (await res.json()) as {
      results?: Array<{ type?: string; id?: string; child_database?: { title?: string } }>;
      has_more?: boolean;
      next_cursor?: string;
    };
    for (const block of data.results || []) {
      const title = block.child_database?.title as NotionDatabaseTitle | undefined;
      if (block.type === 'child_database' && block.id && title && title in DB_ENV_MAP) {
        discovered[title] = block.id;
      }
    }
    cursor = data.has_more ? data.next_cursor : undefined;
  } while (cursor);
  return discovered;
}

async function resolveDatabaseId(
  token: string,
  dbTitle: NotionDatabaseTitle,
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch,
  discoveredCache?: Partial<Record<NotionDatabaseTitle, string>>
): Promise<{ id: string | null; cache: Partial<Record<NotionDatabaseTitle, string>> }> {
  const explicit = env[DB_ENV_MAP[dbTitle]];
  if (explicit && explicit.trim()) {
    return { id: explicit.trim(), cache: discoveredCache || {} };
  }
  const cache =
    discoveredCache && Object.keys(discoveredCache).length > 0
      ? discoveredCache
      : env.NOTION_PARENT_PAGE_ID
        ? await discoverNotionDatabases(token, env.NOTION_PARENT_PAGE_ID.trim(), fetchImpl)
        : {};
  return { id: cache[dbTitle] ?? null, cache };
}

async function findExistingByStableId(
  token: string,
  databaseId: string,
  stableId: string,
  fetchImpl: typeof fetch
): Promise<{ id: string } | null> {
  const res = await fetchImpl(`${NOTION_API_BASE}/databases/${databaseId}/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      filter: {
        property: 'Stable ID',
        rich_text: { equals: stableId },
      },
      page_size: 1,
    }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { results?: Array<{ id?: string }> };
  const match = data.results?.[0];
  return match?.id ? { id: match.id } : null;
}

async function verifyCreatedPage(
  token: string,
  pageId: string,
  fetchImpl: typeof fetch
): Promise<boolean> {
  const res = await fetchImpl(`${NOTION_API_BASE}/pages/${pageId}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_VERSION,
    },
  });
  return res.ok;
}

export async function createManualContentInNotion(
  input: CreateContentInput,
  options: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<CreateContentResult> {
  const { env = process.env, fetchImpl = globalThis.fetch } = options;

  if (!input || typeof input !== 'object' || !ALLOWED_KINDS.has(input.kind)) {
    return { ok: false, statusCode: 400, error: `Unsupported content kind "${String(input?.kind)}"` };
  }

  const creds = resolveNotionCredentials({
    allowLocalVault: !(import.meta.env?.PROD === true || env.NODE_ENV === 'production'),
    env,
  });
  if (!creds.token) {
    return { ok: false, statusCode: 500, error: creds.diagnosticError || 'NOTION_TOKEN is not configured' };
  }

  const targetTitle = KIND_TO_DATABASE_TITLE[input.kind];
  let dbCache: Partial<Record<NotionDatabaseTitle, string>> = {};
  let targetDbId: string | null = null;
  try {
    const resolved = await resolveDatabaseId(creds.token, targetTitle, env, fetchImpl, dbCache);
    targetDbId = resolved.id;
    dbCache = resolved.cache;
  } catch (err) {
    return { ok: false, statusCode: 502, error: err instanceof Error ? err.message : String(err) };
  }

  // Strictly NO fallback routing to Daily Deploy Publications for journals/stories/social posts.
  if (!targetDbId) {
    return {
      ok: false,
      statusCode: 500,
      error: `Target Notion database "${targetTitle}" (${DB_ENV_MAP[targetTitle]}) is not configured and could not be discovered from NOTION_PARENT_PAGE_ID.`,
    };
  }

  const initialBuild = buildNotionCreatePayload(targetDbId, input);
  if (!initialBuild.ok) return { ok: false, statusCode: 400, error: initialBuild.error };

  try {
    // 1. Idempotency check: prevent duplicate creation on retried requests
    const existing = await findExistingByStableId(creds.token, targetDbId, initialBuild.stableId, fetchImpl);
    if (existing) {
      const editorKind = resolveEditorKind(input.kind);
      return {
        ok: true,
        statusCode: 200,
        pageId: existing.id,
        stableId: initialBuild.stableId,
        slug: initialBuild.slug,
        contentKind: input.kind,
        editorKind,
        editorUrl: buildEditorRedirectUrl(existing.id, input.kind),
        deduplicated: true,
        verified: true,
      };
    }

    // 2. For website publications without an explicit Entry relation, auto-create companion Content Calendar row
    let calendarEntryPageId = input.calendarEntryPageId ?? null;
    if (
      initialBuild.editorKind === 'publication' &&
      !calendarEntryPageId &&
      input.autoCreateCalendarEntry !== false
    ) {
      const resolvedCal = await resolveDatabaseId(creds.token, 'Content Calendar', env, fetchImpl, dbCache);
      dbCache = resolvedCal.cache;
      if (resolvedCal.id) {
        const calStableId = crypto.randomUUID();
        const calBuild = buildNotionCreatePayload(resolvedCal.id, {
          kind: 'social-post',
          title: input.title,
          markdown: input.markdown,
          platform: 'Daily Deploy',
          dueAt: input.dueAt,
          storyPageId: input.storyPageId,
          mediaIds: input.mediaIds,
          stableId: calStableId,
        });
        if (calBuild.ok) {
          const calRes = await fetchImpl(`${NOTION_API_BASE}/pages`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${creds.token}`,
              'Notion-Version': NOTION_VERSION,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(calBuild.body),
          });
          if (calRes.ok) {
            const calCreated = (await calRes.json()) as { id?: string };
            if (calCreated.id) calendarEntryPageId = calCreated.id;
          }
        }
      }
    }

    const built = buildNotionCreatePayload(targetDbId, {
      ...input,
      stableId: initialBuild.stableId,
      calendarEntryPageId,
    });
    if (!built.ok) return { ok: false, statusCode: 400, error: built.error };

    // 3. Create page in target Notion database
    const res = await fetchImpl(`${NOTION_API_BASE}/pages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.token}`,
        'Notion-Version': NOTION_VERSION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(built.body),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return { ok: false, statusCode: 502, error: `Notion API /pages failed (${res.status}): ${txt.slice(0, 200)}` };
    }
    const created = (await res.json()) as { id?: string };
    if (!created.id) {
      return { ok: false, statusCode: 502, error: 'Notion API /pages did not return a page id' };
    }

    // 4. Read-back verification before returning redirect URL
    const verified = await verifyCreatedPage(creds.token, created.id, fetchImpl);
    if (!verified) {
      return {
        ok: false,
        statusCode: 502,
        pageId: created.id,
        error: 'Page was created in Notion but read-back verification failed.',
      };
    }

    return {
      ok: true,
      statusCode: 201,
      pageId: created.id,
      calendarEntryPageId,
      stableId: built.stableId,
      slug: built.slug,
      contentKind: input.kind,
      editorKind: built.editorKind,
      editorUrl: buildEditorRedirectUrl(created.id, input.kind),
      deduplicated: false,
      verified: true,
      payload: built.body,
    };
  } catch (err) {
    return { ok: false, statusCode: 502, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface RegisterMediaAssetInput {
  name: string;
  alt: string;
  sha256?: string;
  storyPageId?: string | null;
  assetUrl?: string | null;
}

export interface RegisterMediaAssetResult {
  ok: boolean;
  statusCode: number;
  pageId?: string;
  stableId?: string;
  error?: string;
}

/**
 * Registers an uploaded media asset in the Notion Media Library strictly matching
 * contract/databases.json (always initialized as Status = 'Private', Synthetic = false).
 */
export async function registerMediaAssetInNotion(
  input: RegisterMediaAssetInput,
  options: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<RegisterMediaAssetResult> {
  const { env = process.env, fetchImpl = globalThis.fetch } = options;
  const name = (input.name || '').trim();
  if (!name) return { ok: false, statusCode: 400, error: 'Media name is required' };
  const alt = (input.alt || '').trim();
  if (!alt) return { ok: false, statusCode: 400, error: 'Alt text is required' };

  const creds = resolveNotionCredentials({
    allowLocalVault: !(import.meta.env?.PROD === true || env.NODE_ENV === 'production'),
    env,
  });
  if (!creds.token) {
    return { ok: false, statusCode: 500, error: creds.diagnosticError || 'NOTION_TOKEN is not configured' };
  }

  let mediaDbId: string | null = null;
  try {
    const resolved = await resolveDatabaseId(creds.token, 'Media Library', env, fetchImpl);
    mediaDbId = resolved.id;
  } catch (err) {
    return { ok: false, statusCode: 502, error: err instanceof Error ? err.message : String(err) };
  }
  if (!mediaDbId) {
    return {
      ok: false,
      statusCode: 500,
      error: 'Target Notion database "Media Library" (NOTION_MEDIA_DB_ID) is not configured or discoverable.',
    };
  }

  const stableId = crypto.randomUUID();
  const properties: Record<string, unknown> = {
    Name: { title: toRichTextChunks(name) },
    'Stable ID': { rich_text: toRichTextChunks(stableId) },
    Revision: { number: 1 },
    Synthetic: { checkbox: false },
    Alt: { rich_text: toRichTextChunks(alt) },
    Status: { select: { name: 'Private' } },
  };
  if (input.storyPageId && NOTION_ID_RE.test(input.storyPageId.trim())) {
    properties['Story'] = { relation: [{ id: input.storyPageId.trim() }] };
  }
  if (input.assetUrl && /^https:\/\//i.test(input.assetUrl.trim())) {
    properties['Asset URL'] = { url: input.assetUrl.trim() };
  }

  try {
    const res = await fetchImpl(`${NOTION_API_BASE}/pages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.token}`,
        'Notion-Version': NOTION_VERSION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ parent: { database_id: mediaDbId }, properties }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return { ok: false, statusCode: 502, error: `Notion Media Library create failed (${res.status}): ${txt.slice(0, 200)}` };
    }
    const created = (await res.json()) as { id?: string };
    return { ok: true, statusCode: 201, pageId: created.id, stableId };
  } catch (err) {
    return { ok: false, statusCode: 502, error: err instanceof Error ? err.message : String(err) };
  }
}
