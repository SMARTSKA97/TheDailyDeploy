import { resolveNotionCredentials } from '../publishing/notion-credentials.mjs';
import { computeApprovalHash, type PublicationJobRecord } from './orchestrator.ts';
import type { AuthoritativeRevalidation } from './scheduled-worker.ts';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';

function getText(props: Record<string, any>, key: string): string {
  return (props?.[key]?.rich_text || []).map((t: any) => t.plain_text || '').join('');
}

function getTitle(props: Record<string, any>): string {
  return (props?.['Name']?.title || []).map((t: any) => t.plain_text || '').join('').trim();
}

function getRelIds(props: Record<string, any>, key: string): string[] {
  return (props?.[key]?.relation || []).map((r: any) => String(r?.id || '')).filter(Boolean);
}

/**
 * Revalidates a queued publication job against the authoritative Notion page
 * immediately before external publication. Verifies:
 * - Page exists and is not archived
 * - Synthetic === false, Public Approval === true
 * - Revision === Approved Revision === job.contentRevision
 * - Eligible workflow status
 * - Exact Title, Markdown, Slug (website), Canonical (social), Due timestamp (UTC)
 * - Exact ordered Media relation IDs
 * - Full SHA-256 approval hash parity when mediaBindings match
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
  if (Boolean(props['Synthetic']?.checkbox)) {
    return { ok: false, reason: 'Authoritative Notion record is marked Synthetic' };
  }
  if (!Boolean(props['Public Approval']?.checkbox)) {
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
  if (isWebsite && status !== 'Available to Deploy') {
    return {
      ok: false,
      reason: `Website status must be "Available to Deploy" (found "${status ?? 'null'}")`,
    };
  }
  if (!isWebsite && status !== 'Scheduled' && status !== 'Approved') {
    return {
      ok: false,
      reason: `Social status must be "Scheduled" or "Approved" (found "${status ?? 'null'}")`,
    };
  }

  // Exact content & metadata parity checks (catches direct Notion edits made without bumping Revision)
  const title = getTitle(props);
  const markdown = getText(props, 'Markdown');
  if (!title || !markdown.trim()) {
    return { ok: false, reason: 'Authoritative Notion record is missing required title or markdown' };
  }
  if (title !== job.payload.title) {
    return { ok: false, reason: 'Title changed in Notion since approval' };
  }
  if (markdown !== job.payload.markdown) {
    return { ok: false, reason: 'Markdown body changed in Notion since approval' };
  }

  if (isWebsite) {
    const slug = getText(props, 'Slug').trim();
    if (!slug) {
      return { ok: false, reason: 'Notion publication is missing required slug' };
    }
    if ((job.payload.slug || '').trim() !== slug) {
      return { ok: false, reason: `Slug changed in Notion since approval ("${slug}")` };
    }
  } else {
    const canonical = (props['Canonical']?.url ?? null) as string | null;
    if ((job.payload.canonicalUrl ?? null) !== canonical) {
      return { ok: false, reason: 'Canonical URL changed in Notion since approval' };
    }
  }

  // Scheduled Due timestamp must still exist and match the approved job timestamp.
  // Rejecting missing Due prevents silent removal in Notion from bypassing schedule checks.
  const dueStart = props['Due']?.date?.start as string | undefined;
  if (!dueStart) {
    return { ok: false, reason: 'Scheduled Due timestamp was removed in Notion since approval' };
  }
  const notionDueMs = Date.parse(dueStart);
  const jobDueMs = Date.parse(job.scheduledAtUtc);
  if (Number.isNaN(notionDueMs) || notionDueMs !== jobDueMs) {
    return { ok: false, reason: 'Scheduled Due timestamp changed in Notion since approval' };
  }

  // Ordered Media relation parity (when job declares mediaIds)
  if (Array.isArray(props['Media']?.relation) || job.mediaIds.length > 0) {
    const notionMediaIds = getRelIds(props, 'Media');
    const sameOrder =
      notionMediaIds.length === job.mediaIds.length &&
      notionMediaIds.every((id, idx) => id === job.mediaIds[idx]);
    if (!sameOrder) {
      return { ok: false, reason: 'Media attachments or ordering changed in Notion since approval' };
    }
  }

  // For website publications, verify every attached Media Library page is still non-synthetic and Cleared
  if (isWebsite && job.mediaIds.length > 0) {
    for (const mediaId of job.mediaIds) {
      if (!/^[a-f0-9-]{32,36}$/i.test(mediaId)) {
        return { ok: false, reason: `Invalid attached Media page ID "${mediaId}"` };
      }
      const mRes = await fetchImpl(`${NOTION_API_BASE}/pages/${mediaId}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${creds.token}`,
          'Notion-Version': NOTION_VERSION,
        },
      });
      if (!mRes.ok) {
        return { ok: false, reason: `Attached Media page ${mediaId} could not be verified (${mRes.status})` };
      }
      const mPage = (await mRes.json()) as { archived?: boolean; properties?: Record<string, any> };
      if (mPage.archived) {
        return { ok: false, reason: `Attached Media page ${mediaId} is archived` };
      }
      if (Boolean(mPage.properties?.['Synthetic']?.checkbox)) {
        return { ok: false, reason: `Attached Media page ${mediaId} is marked Synthetic` };
      }
      const mStatus = mPage.properties?.['Status']?.select?.name ?? null;
      if (mStatus !== 'Cleared') {
        return {
          ok: false,
          reason: `Attached Media page ${mediaId} is "${mStatus ?? 'null'}" (must be "Cleared" for website publication)`,
        };
      }
    }
  }

  // Full approval hash parity against authoritative Notion fields
  const expectedHash = computeApprovalHash({
    notionPageId: job.notionPageId,
    contentRevision: revision,
    destination: job.destination,
    destinationAccountId: job.destinationAccountId ?? null,
    scheduledAtUtc: job.scheduledAtUtc,
    title,
    markdown,
    mediaIds: job.mediaIds,
    mediaBindings: job.mediaBindings,
  });
  if (expectedHash !== job.approvalHash) {
    return { ok: false, reason: 'Authoritative approval hash mismatch against job snapshot' };
  }

  return { ok: true };
}
