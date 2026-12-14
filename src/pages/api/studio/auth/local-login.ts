import type { APIRoute } from 'astro';
import { createLocalDevSessionCookie, isLocalhostRequest } from '../../../../lib/studio/auth';
import { getRuntimeEnv } from '../../../../lib/studio/env';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const runtimeEnv = await getRuntimeEnv();
  const isProd = import.meta.env.PROD || runtimeEnv.NODE_ENV === 'production';
  const localAllowed =
    import.meta.env.DEV ||
    runtimeEnv.STUDIO_LOCAL_DEV === 'true' ||
    runtimeEnv.DAILY_DEPLOY_PREVIEW === 'true';

  if (isProd || !localAllowed || !isLocalhostRequest(request)) {
    return new Response(
      JSON.stringify({ error: 'Local dev login is disabled outside localhost development' }),
      { status: 403, headers: { 'Content-Type': 'application/json; charset=utf-8' } },
    );
  }

  const { sessionValue } = createLocalDevSessionCookie('local-admin@localhost');
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Set-Cookie': `dd_studio_session=${encodeURIComponent(sessionValue)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200`,
  });

  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
};
