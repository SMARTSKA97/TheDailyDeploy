import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { toggleProjectVisibility, type ProjectToggleInput } from '../../../../lib/studio/notion-writer';
import { getStudioSnapshot } from '../../../../lib/studio/notion-studio';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const runtimeEnv = await getRuntimeEnv();
  let body: ProjectToggleInput;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return new Response(JSON.stringify({ ok: false, error: 'Request body must be a JSON object' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    body = parsed as ProjectToggleInput;
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const result = await toggleProjectVisibility(body, { env: runtimeEnv });
  if (result.ok) {
    await getStudioSnapshot({ forceRefresh: true, env: runtimeEnv, devOrigin: new URL(request.url).origin }).catch(
      () => null,
    );
  }

  return new Response(JSON.stringify(result), {
    status: result.statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
};
