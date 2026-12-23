import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../lib/studio/env';
import { getTrafficDb } from '../../../lib/traffic/db';
import { recordVisitorEvent } from '../../../lib/traffic/service';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  if (env.DAILYDEPLOY_ANALYTICS_ENABLED === 'false') {
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  }
  const db = await getTrafficDb();
  try {
    const result = await recordVisitorEvent(request, db);
    return new Response(null, {
      status: result.status,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch {
    return new Response(null, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
};
