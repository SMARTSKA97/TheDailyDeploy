import type { APIRoute } from 'astro';
import { listPlatformCapabilities } from '../../../../lib/studio/adapters';
import { authenticateStudioRequest } from '../../../../lib/studio/auth';
import { getRuntimeEnv } from '../../../../lib/studio/env';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const session = await authenticateStudioRequest(request, env);
  if (!session.authenticated) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  return new Response(
    JSON.stringify({
      platforms: listPlatformCapabilities(),
      productionPublishingEnabled: false,
      defaultDryRun: true,
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    }
  );
};
