import crypto from 'node:crypto';
import type { APIRoute } from 'astro';
import { authenticateStudioRequest, validateCsrf } from '../../../../lib/studio/auth';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { getTrafficDb } from '../../../../lib/traffic/db';
import { createPublicationJob, type JobContentKind } from '../../../../lib/studio/job-repo';
import { computeApprovalHash, type MediaBinding } from '../../../../lib/studio/orchestrator';
import { normalizeKolkataDateTime } from '../../../../lib/studio/notion-writer';
import type { DestinationId } from '../../../../lib/studio/adapters';

export const prerender = false;

const ALLOWED_DESTINATIONS = new Set<DestinationId>([
  'daily-deploy',
  'portfolio',
  'linkedin',
  'facebook',
  'x',
  'devto',
  'instagram',
  'hashnode',
  'reddit',
]);

const ALLOWED_CONTENT_KINDS = new Set<JobContentKind>([
  'article',
  'journal',
  'tutorial',
  'story',
  'release-note',
  'showcase',
  'update',
  'social-post',
]);

interface EnqueueRequestBody {
  notionPageId: string;
  contentKind: JobContentKind;
  destination: DestinationId;
  destinationAccountId?: string | null;
  contentRevision: number;
  approvedRevision: number;
  scheduledAt: string;
  title: string;
  slug?: string;
  markdown: string;
  mediaBindings?: MediaBinding[];
  synthetic?: boolean;
  dryRun?: boolean;
  idempotencyKey?: string;
}

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const session = await authenticateStudioRequest(request, env);
  if (!session.authenticated) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  const csrf = validateCsrf(request, session);
  if (!csrf.ok) {
    return new Response(JSON.stringify({ ok: false, error: csrf.reason }), {
      status: 403,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  let body: EnqueueRequestBody;
  try {
    body = (await request.json()) as EnqueueRequestBody;
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (body.synthetic) {
    return new Response(JSON.stringify({ ok: false, error: 'Synthetic records cannot be queued for publication' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  if (!body.notionPageId || !/^[a-f0-9-]{32,36}$/i.test(body.notionPageId)) {
    return new Response(JSON.stringify({ ok: false, error: 'Valid notionPageId is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  if (!ALLOWED_DESTINATIONS.has(body.destination)) {
    return new Response(JSON.stringify({ ok: false, error: `Unsupported destination "${String(body.destination)}"` }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  if (!ALLOWED_CONTENT_KINDS.has(body.contentKind)) {
    return new Response(JSON.stringify({ ok: false, error: `Unsupported contentKind "${String(body.contentKind)}"` }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  if (
    typeof body.contentRevision !== 'number' ||
    body.contentRevision < 1 ||
    body.approvedRevision !== body.contentRevision
  ) {
    return new Response(
      JSON.stringify({ ok: false, error: 'approvedRevision must match exact contentRevision (>= 1)' }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }
  if (!body.title?.trim() || !body.markdown?.trim()) {
    return new Response(JSON.stringify({ ok: false, error: 'title and markdown are required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  let scheduledAtUtc: string;
  try {
    const normalized = normalizeKolkataDateTime(body.scheduledAt);
    if (!normalized) throw new Error('scheduledAt is required');
    scheduledAtUtc = new Date(normalized).toISOString();
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Invalid scheduledAt' }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }

  const db = await getTrafficDb();
  if (!db) {
    return new Response(
      JSON.stringify({ ok: false, error: 'DAILYDEPLOY_DATABASE_URL is not configured' }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }

  const mediaBindings = Array.isArray(body.mediaBindings)
    ? body.mediaBindings.filter(
        (m): m is MediaBinding =>
          Boolean(m) && typeof m.id === 'string' && typeof m.sha256 === 'string' && m.id.length > 0 && m.sha256.length > 0
      )
    : [];
  const mediaIds = mediaBindings.map((m) => m.id);
  const dryRun = body.dryRun !== false; // Default safely to dryRun = true

  const approvalHash = computeApprovalHash({
    notionPageId: body.notionPageId,
    contentRevision: body.contentRevision,
    destination: body.destination,
    destinationAccountId: body.destinationAccountId ?? null,
    scheduledAtUtc,
    title: body.title.trim(),
    markdown: body.markdown,
    mediaIds,
    mediaBindings,
  });

  const idempotencyKey =
    body.idempotencyKey?.trim() ||
    `${body.notionPageId}:${body.destination}:r${body.contentRevision}:${approvalHash.slice(0, 16)}`;

  try {
    const actor = session.email || 'studio-admin';
    const result = await createPublicationJob(
      db,
      {
        id: crypto.randomUUID(),
        idempotencyKey,
        notionPageId: body.notionPageId,
        contentKind: body.contentKind,
        destination: body.destination,
        destinationAccountId: body.destinationAccountId ?? null,
        contentRevision: body.contentRevision,
        approvedRevision: body.approvedRevision,
        approvalHash,
        approvedBy: actor,
        synthetic: false,
        dryRun,
        scheduledAtUtc,
        payload: {
          notionPageId: body.notionPageId,
          contentRevision: body.contentRevision,
          title: body.title.trim(),
          slug: body.slug?.trim() || undefined,
          markdown: body.markdown,
          mediaIds,
        },
        mediaBindings,
        status: 'scheduled',
      },
      actor
    );

    return new Response(
      JSON.stringify({ ok: true, created: result.created, job: result.job }),
      {
        status: result.created ? 201 : 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }
};
