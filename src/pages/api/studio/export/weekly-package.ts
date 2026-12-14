import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { getStudioSnapshot } from '../../../../lib/studio/notion-studio';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const runtimeEnv = await getRuntimeEnv();
  const snapshot = await getStudioSnapshot({
    env: runtimeEnv,
    devOrigin: new URL(request.url).origin,
  });

  const mediaById = new Map(snapshot.media.map((m) => [m.pageId, m]));

  const pkg = {
    exportedAt: new Date().toISOString(),
    timezone: 'Asia/Kolkata',
    socialPosts: snapshot.calendar
      .filter((c) => c.status !== 'Archived')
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
      .filter((p) => p.status !== 'Archived')
      .map((p) => ({
        id: p.stableId || p.pageId,
        slug: p.slug,
        title: p.title,
        status: p.status,
        revision: p.revision,
        approvedRevision: p.approvedRevision,
        publicApproval: p.publicApproval,
        dueAt: p.dueAt,
      })),
  };

  return new Response(`${JSON.stringify(pkg, null, 2)}\n`, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="daily-deploy-weekly-package.json"',
    },
  });
};
