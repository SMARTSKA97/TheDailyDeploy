import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { updateNotionRecord, type EditableKind } from '../../../../lib/studio/notion-writer';
import { getStudioSnapshot } from '../../../../lib/studio/notion-studio';

export const prerender = false;

interface RescheduleItem {
  pageId: string;
  kind: EditableKind;
  dueAt: string | null;
  expectedLastEdited?: string;
  expectedRevision?: number | null;
}

export const POST: APIRoute = async ({ request }) => {
  const runtimeEnv = await getRuntimeEnv();
  let body: { items?: RescheduleItem[] };
  try {
    body = (await request.json()) as { items?: RescheduleItem[] };
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0 || items.length > 50) {
    return new Response(JSON.stringify({ ok: false, error: 'Provide between 1 and 50 items to reschedule' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const devOrigin = new URL(request.url).origin;
  const results = [];
  let anySuccess = false;

  // Serialized updates to avoid Notion rate-limit bursts
  for (const item of items) {
    const res = await updateNotionRecord(
      {
        pageId: item.pageId,
        kind: item.kind === 'publication' ? 'publication' : 'calendar',
        dueAt: item.dueAt,
        expectedLastEdited: item.expectedLastEdited,
        expectedRevision: item.expectedRevision,
      },
      { env: runtimeEnv, devOrigin },
    );
    if (res.ok) anySuccess = true;
    results.push({ pageId: item.pageId, ...res });
  }

  if (anySuccess) {
    await getStudioSnapshot({ forceRefresh: true, env: runtimeEnv, devOrigin }).catch(() => null);
  }

  const hasConflict = results.some((r) => r.conflict);
  const allOk = results.every((r) => r.ok);

  return new Response(
    JSON.stringify({
      ok: allOk,
      results,
    }),
    {
      status: allOk ? 200 : hasConflict ? 409 : 207,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    },
  );
};
