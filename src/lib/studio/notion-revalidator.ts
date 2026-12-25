import { resolveNotionCredentials } from '../publishing/notion-credentials.mjs';
import type { PublicationJobRecord } from './orchestrator.ts';
import type { AuthoritativeRevalidation } from './scheduled-worker.ts';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';

function getText(props: Record<string, any>, key: string): string {
  return (props?.[key]?.rich_text || []).map((t: any) => t.plain_text || '').join('').trim();
}

function getTitle(props: Record<string, any>): string {
  return (props?.['Name']?.title || []).map((t: any) => t.plain_text || '').join('').trim();
}

/**
 * Revalidates a queued publication job against the authoritative Notion page
 * immediately before external publication. Rejects synthetic records, revoked
 * approvals, drifted revisions, or ineligible workflow statuses.
 */
export async function revalidateJobAgainstNotion(
  job: PublicationJobRecord,
  options: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<AuthoritativeRevalidation> {
  const { env = process.env, fetchImpl = globalThis.fetch } = options;

  if (!job.notionPageId || !/^[a-f0-9-]{32,36}$/i.test(job.notionPageId)) {
    return { ok: false, reason: 'Job is missing a valid Notion page ID' };
  }

  const creds = resolveNotionCredentials({
    allowLocalVault: !(import.meta.env?.PROD === true || env.NODE_ENV === 'production'),
    env,
  });
  if (!creds.token) {
    return { ok: false, reason: creds.diagnosticError || 'NOTION_TOKEN is not configured' };
  }

  const res = await fetchImpl(`${NOTION_API_BASE}/pages/${job.notionPageId}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${creds.token}`,
      'Notion-Version': NOTION_VERSION,
    },
  });

  if (!res.ok) {
    return { ok: false, reason: `Notion page fetch failed (${res.status})` };
  }

  const page = (await res.json()) as { archived?: boolean; properties?: Record<string, any> };
  if (page.archived) {
    return { ok: false, reason: 'Notion page is archived' };
  }

  const props = page.properties || {};
  const synthetic = Boolean(props['Synthetic']?.checkbox);
  if (synthetic) {
    return { ok: false, reason: 'Authoritative Notion record is marked Synthetic' };
  }

  const publicApproval = Boolean(props['Public Approval']?.checkbox);
  if (!publicApproval) {
    return { ok: false, reason: 'Authoritative Notion record no longer has Public Approval' };
  }

  const revision = typeof props['Revision']?.number === 'number' ? props['Revision'].number : null;
  const approvedRevision =
    typeof props['Approved Revision']?.number === 'number' ? props['Approved Revision'].number : null;

  if (revision !== job.contentRevision) {
    return {
      ok: false,
      reason: `Revision drift: Notion is at rev ${revision ?? 'null'}, job expects rev ${job.contentRevision}`,
    };
  }
  if (approvedRevision !== job.contentRevision) {
    return {
      ok: false,
      reason: `Approval drift: Notion Approved Revision is ${approvedRevision ?? 'null'}, job expects rev ${job.contentRevision}`,
    };
  }

  const status = props['Status']?.select?.name ?? null;
  const isWebsite = job.destination === 'daily-deploy' || job.destination === 'portfolio';
  if (isWebsite) {
    if (status !== 'Available to Deploy') {
      return {
        ok: false,
        reason: `Website status must be "Available to Deploy" (found "${status ?? 'null'}")`,
      };
    }
    const title = getTitle(props);
    const slug = getText(props, 'Slug');
    const markdown = getText(props, 'Markdown');
    if (!title || !slug || !markdown) {
      return { ok: false, reason: 'Notion publication is missing required title, slug, or markdown' };
    }
  } else if (status !== 'Scheduled' && status !== 'Approved') {
    return {
      ok: false,
      reason: `Social status must be "Scheduled" or "Approved" (found "${status ?? 'null'}")`,
    };
  }

  return { ok: true };
}
