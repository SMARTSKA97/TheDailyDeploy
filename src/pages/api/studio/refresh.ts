import type { APIRoute } from 'astro';
import { getStudioSnapshot } from '../../../lib/studio/notion-studio';
import { getRuntimeEnv } from '../../../lib/studio/env';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const runtimeEnv = await getRuntimeEnv();
  const snapshot = await getStudioSnapshot({
    forceRefresh: true,
    env: runtimeEnv,
    devOrigin: new URL(request.url).origin,
  });

  return new Response(
    JSON.stringify({
      connected: snapshot.connected,
      credentialSource: snapshot.credentialSource,
      lastSyncedAt: snapshot.lastSyncedAt,
      error: snapshot.error,
      metrics: snapshot.metrics,
    }),
    {
      status: snapshot.connected ? 200 : 502,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    },
  );
};
