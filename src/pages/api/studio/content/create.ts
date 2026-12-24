import type { APIRoute } from 'astro';
import { authenticateStudioRequest, validateCsrf } from '../../../../lib/studio/auth';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { createManualContentInNotion, type CreateContentInput } from '../../../../lib/studio/notion-creator';

export const prerender = false;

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

  let input: CreateContentInput;
  try {
    input = (await request.json()) as CreateContentInput;
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const result = await createManualContentInNotion(input, { env });
  return new Response(JSON.stringify(result), {
    status: result.statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
};
