import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { getStudioSnapshot } from '../../../../lib/studio/notion-studio';
import { toSafeCsvCell } from '../../../../lib/studio/notion-writer';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const runtimeEnv = await getRuntimeEnv();
  const snapshot = await getStudioSnapshot({
    env: runtimeEnv,
    devOrigin: new URL(request.url).origin,
  });

  const header = ['Name', 'Status', 'Measured', 'Impressions', 'Clicks'].map(toSafeCsvCell).join(',');
  const rows = snapshot.analytics.map((a) =>
    [a.title, a.status || 'Pending', a.measuredAt || '', a.impressions ?? 0, a.clicks ?? 0]
      .map(toSafeCsvCell)
      .join(','),
  );
  const csv = [header, ...rows].join('\r\n');

  return new Response(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="daily-deploy-analytics.csv"',
    },
  });
};
