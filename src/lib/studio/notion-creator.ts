import crypto from 'node:crypto';
import { resolveNotionCredentials } from '../publishing/notion-credentials.mjs';
import { normalizeKolkataDateTime } from './notion-writer.ts';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';

export type CreatableContentKind =
  | 'article'
  | 'journal'
  | 'story'
  | 'tutorial'
  | 'release-note'
  | 'social-post';

const ALLOWED_KINDS = new Set<CreatableContentKind>([
  'article',
  'journal',
  'story',
  'tutorial',
  'release-note',
  'social-post',
]);

export interface CreateContentInput {
  kind: CreatableContentKind;
  title: string;
  slug?: string;
  markdown: string;
  dueAt?: string | null;
  projectPageId?: string | null;
  platform?: string | null;
}

export interface CreateContentResult {
  ok: boolean;
  statusCode: number;
  error?: string;
  pageId?: string;
  stableId?: string;
  slug?: string;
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

function toRichTextChunks(text: string): Array<{ type: 'text'; text: { content: string } }> {
  if (!text) return [];
  const chunks: Array<{ type: 'text'; text: { content: string } }> = [];
  for (let i = 0; i < text.length; i += 1900) {
    chunks.push({ type: 'text', text: { content: text.slice(i, i + 1900) } });
  }
  return chunks;
}

/**
 * Validates and builds a Notion page-creation payload for manually authored Studio content.
 * Always initializes as Draft with Revision = 1, Public Approval = false, Synthetic = false.
 */
export function buildNotionCreatePayload(
  databaseId: string,
  input: CreateContentInput
): { ok: true; stableId: string; slug: string; body: Record<string, unknown> } | { ok: false; error: string } {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Invalid request body' };
  if (!ALLOWED_KINDS.has(input.kind)) return { ok: false, error: `Unsupported content kind "${String(input.kind)}"` };
  const title = (input.title || '').trim();
  if (!title) return { ok: false, error: 'Title is required' };
  const markdown = (input.markdown || '').trim();
  if (!markdown) return { ok: false, error: 'Markdown content is required' };

  const slug = (input.slug?.trim() || slugifyTitle(title)).toLowerCase();
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
    return { ok: false, error: 'Slug must be lowercase alphanumeric with hyphens' };
  }

  let normalizedDue: string | null = null;
  if (input.dueAt) {
    try {
      normalizedDue = normalizeKolkataDateTime(input.dueAt);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid dueAt timestamp' };
    }
  }

  const stableId = `manual-${input.kind}-${crypto.randomUUID().slice(0, 8)}`;
  const nowIso = new Date().toISOString();

  const properties: Record<string, unknown> = {
    Name: { title: toRichTextChunks(title) },
    Slug: { rich_text: toRichTextChunks(slug) },
    'Stable ID': { rich_text: toRichTextChunks(stableId) },
    Markdown: { rich_text: toRichTextChunks(markdown) },
    Status: { select: { name: 'Draft' } },
    Revision: { number: 1 },
    'Public Approval': { checkbox: false },
    Synthetic: { checkbox: false },
    Developed: { date: { start: nowIso } },
  };

  if (normalizedDue) properties['Due'] = { date: { start: normalizedDue } };
  if (input.kind === 'social-post' && input.platform) {
    properties['Platform'] = { select: { name: input.platform.trim() } };
  }
  if (input.projectPageId && /^[a-f0-9-]{32,36}$/i.test(input.projectPageId)) {
    properties['Project'] = { relation: [{ id: input.projectPageId }] };
  }

  return {
    ok: true,
    stableId,
    slug,
    body: {
      parent: { database_id: databaseId },
      properties,
    },
  };
}

export async function createManualContentInNotion(
  input: CreateContentInput,
  options: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<CreateContentResult> {
  const { env = process.env, fetchImpl = globalThis.fetch } = options;

  const targetDbId =
    input.kind === 'social-post'
      ? env.NOTION_CALENDAR_DB_ID
      : input.kind === 'story'
        ? env.NOTION_STORIES_DB_ID || env.NOTION_PUBLICATIONS_DB_ID
        : input.kind === 'journal'
          ? env.NOTION_JOURNAL_DB_ID || env.NOTION_PUBLICATIONS_DB_ID
          : env.NOTION_PUBLICATIONS_DB_ID;

  if (!targetDbId) {
    return {
      ok: false,
      statusCode: 500,
      error: `Target Notion database ID is not configured for kind "${input.kind}".`,
    };
  }

  const built = buildNotionCreatePayload(targetDbId, input);
  if (!built.ok) return { ok: false, statusCode: 400, error: built.error };

  const creds = resolveNotionCredentials({
    allowLocalVault: !(import.meta.env?.PROD === true || env.NODE_ENV === 'production'),
    env,
  });
  if (!creds.token) {
    return { ok: false, statusCode: 500, error: creds.diagnosticError || 'NOTION_TOKEN is not configured' };
  }

  try {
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
    return {
      ok: true,
      statusCode: 201,
      pageId: created.id,
      stableId: built.stableId,
      slug: built.slug,
      payload: built.body,
    };
  } catch (err) {
    return { ok: false, statusCode: 502, error: err instanceof Error ? err.message : String(err) };
  }
}
