import { defineMiddleware } from 'astro:middleware';
import { authenticateStudioRequest, validateCsrf } from './lib/studio/auth';
import { getRuntimeEnv } from './lib/studio/env';

const PRIVATE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, private',
  Pragma: 'no-cache',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

function applyPrivateHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(PRIVATE_HEADERS)) {
    headers.set(k, v);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  const isStudioPage = pathname === '/studio' || pathname.startsWith('/studio/');
  const isStudioApi = pathname.startsWith('/api/studio/');

  if (!isStudioPage && !isStudioApi) {
    return next();
  }

  // Allow /studio/login/ and /api/studio/auth/local-login/ without an existing session
  const isLoginRoute = pathname === '/studio/login' || pathname === '/studio/login/';
  const isLocalLoginApi = pathname === '/api/studio/auth/local-login' || pathname === '/api/studio/auth/local-login/';
  const isLogoutApi = pathname === '/api/studio/auth/logout' || pathname === '/api/studio/auth/logout/';

  if (isLoginRoute || isLocalLoginApi) {
    const res = await next();
    return applyPrivateHeaders(res);
  }

  const runtimeEnv = await getRuntimeEnv();
  const session = await authenticateStudioRequest(context.request, runtimeEnv);

  if (!session.authenticated) {
    if (isStudioApi) {
      return applyPrivateHeaders(
        new Response(JSON.stringify({ error: 'Unauthorized', reason: session.reason }), {
          status: 401,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        }),
      );
    }
    return applyPrivateHeaders(context.redirect('/studio/login/'));
  }

  if (!isLogoutApi) {
    const csrf = validateCsrf(context.request, session);
    if (!csrf.ok) {
      return applyPrivateHeaders(
        new Response(JSON.stringify({ error: 'Forbidden', reason: csrf.reason }), {
          status: 403,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        }),
      );
    }
  }

  (context.locals as any).studioSession = session;
  const res = await next();
  return applyPrivateHeaders(res);
});
