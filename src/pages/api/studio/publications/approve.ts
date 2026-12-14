import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { approveWebsitePublication, type ApprovalActionInput } from '../../../../lib/studio/notion-writer';
import { getStudioSnapshot } from '../../../../lib/studio/notion-studio';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const runtimeEnv = await getRuntimeEnv();
  let body: ApprovalActionInput;
  try {
    body = (await request.json()) as ApprovalActionInput;
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  if (body.action !== 'approve' && body.action !== 'archive') {
    return new Response(JSON.stringify({ ok: false, error: 'action must be "approve" or "archive"' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const devOrigin = new URL(request.url).origin;
  const result = await approveWebsitePublication(body, { env: runtimeEnv, devOrigin });

  if (result.ok) {
    await getStudioSnapshot({ forceRefresh: true, env: runtimeEnv, devOrigin }).catch(() => null);
  }

  return new Response(JSON.stringify(result), {
    status: result.statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
