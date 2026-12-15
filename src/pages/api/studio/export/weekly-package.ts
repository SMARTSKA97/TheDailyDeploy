import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { getStudioSnapshot } from '../../../../lib/studio/notion-studio';
import { getKolkataWeekWindow, isInKolkataWeek } from '../../../../lib/studio/week-helpers';

export const prerender = false;

export const GET: APIRoute = async ({ request, url }) => {
  const runtimeEnv = await getRuntimeEnv();
  const snapshot = await getStudioSnapshot({
    env: runtimeEnv,
    devOrigin: url.origin,
  });

  const scopeAll = url.searchParams.get('scope') === 'all';
  const weekWindow = getKolkataWeekWindow(url.searchParams.get('weekStart'));
  const mediaById = new Map(snapshot.media.map((m) => [m.pageId, m]));

  const inSelectedWeek = (dueAt: string | null | undefined) =>
    scopeAll ? true : isInKolkataWeek(dueAt, weekWindow);

  const pkg = {
    exportedAt: new Date().toISOString(),
    timezone: 'Asia/Kolkata',
    scope: scopeAll ? 'all' : 'week',
    weekStart: weekWindow.weekStart,
    weekEnd: weekWindow.weekEnd,
    socialPosts: snapshot.calendar
      .filter((c) => c.status !== 'Archived' && inSelectedWeek(c.dueAt))
      .map((c) => ({
        id: c.stableId || c.pageId,
        platform: c.platform,
        status: c.status,
        title: c.title,
        dueAt: c.dueAt,
        markdown: c.markdown,
        media: (c.mediaIds || [])
          .map((id: string) => mediaById.get(id))
          .filter(Boolean)
          .map((m: any) => ({ title: m.title, alt: m.alt, status: m.status, assetUrl: m.assetUrl })),
      })),
    websiteCandidates: snapshot.publications
      .filter((p) => p.status !== 'Archived' && inSelectedWeek(p.dueAt))
      .map((p) => ({
        id: p.stableId || p.pageId,
        slug: p.slug,
        title: p.title,
        status: p.status,
        revision: p.revision,
        approvedRevision: p.approvedRevision,
        publicApproval: p.publicApproval,
        dueAt: p.dueAt,
        markdown: p.markdown || '',
        media: (p.mediaIds || [])
          .map((id: string) => mediaById.get(id))
          .filter(Boolean)
          .map((m: any) => ({ title: m.title, alt: m.alt, status: m.status, assetUrl: m.assetUrl })),
      })),
  };

  const filename = scopeAll
    ? 'daily-deploy-all-package.json'
    : `daily-deploy-week-${weekWindow.weekStart}.json`;

  return new Response(`${JSON.stringify(pkg, null, 2)}\n`, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
};
