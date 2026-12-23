import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../lib/studio/env';
import { getTrafficDb } from '../../../lib/traffic/db';
import { buildTrafficReport } from '../../../lib/traffic/service';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const env = await getRuntimeEnv();
  if (env.DAILYDEPLOY_ANALYTICS_ENABLED === 'false') {
    return new Response(JSON.stringify({ available: false }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  const days = Number(url.searchParams.get('days') || '30');
  const startDate = url.searchParams.get('start');
  const endDate = url.searchParams.get('end');
  const hourly = url.searchParams.get('hourly') === '1';
  const db = await getTrafficDb();
  try {
    const report = await buildTrafficReport(db, { days, startDate, endDate, hourly });
    return new Response(JSON.stringify(report), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return new Response(JSON.stringify({ available: false }), {
      status: 503,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }
};
