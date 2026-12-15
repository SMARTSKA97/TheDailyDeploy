import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { getStudioSnapshot } from '../../../../lib/studio/notion-studio';
import { buildZipArchive, type ZipInputFile } from '../../../../lib/studio/zip';

export const prerender = false;

function safeSlug(input: string, fallback: string): string {
  const s = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return s || fallback;
}

export const GET: APIRoute = async ({ request }) => {
  const runtimeEnv = await getRuntimeEnv();
  const snapshot = await getStudioSnapshot({
    env: runtimeEnv,
    devOrigin: new URL(request.url).origin,
  });

  const files: ZipInputFile[] = [];
  const manifestData = {
    exportedAt: new Date().toISOString(),
    timezone: 'Asia/Kolkata',
    socialPostsCount: snapshot.calendar.filter((c) => c.status !== 'Archived').length,
    websiteArticlesCount: snapshot.publications.filter((p) => p.status !== 'Archived').length,
  };

  files.push({
    name: 'manifest.json',
    data: `${JSON.stringify(manifestData, null, 2)}\n`,
  });

  for (const c of snapshot.calendar.filter((item) => item.status !== 'Archived')) {
    const plat = safeSlug(c.platform || 'social', 'social');
    const name = safeSlug(c.title, c.pageId.slice(0, 8));
    files.push({
      name: `social/${plat}/${name}.md`,
      data: `# ${c.title}\n\nPlatform: ${c.platform}\nStatus: ${c.status}\nDue: ${c.dueAt || 'Unscheduled'}\n\n${c.markdown || ''}\n`,
    });
  }

  for (const p of snapshot.publications.filter((item) => item.status !== 'Archived')) {
    const name = safeSlug(p.slug || p.title, p.pageId.slice(0, 8));
    files.push({
      name: `website/${name}.md`,
      data: `# ${p.title}\n\nSlug: ${p.slug || ''}\nStatus: ${p.status}\nRevision: ${p.revision ?? 1}\n\n${p.markdown || ''}\n`,
    });
  }

  const zipBytes = buildZipArchive(files);

  return new Response(zipBytes, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="daily-deploy-weekly-package.zip"',
    },
  });
};
