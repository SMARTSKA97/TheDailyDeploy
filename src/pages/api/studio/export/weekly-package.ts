import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { getStudioSnapshot } from '../../../../lib/studio/notion-studio';
import { buildEditorialExportPackage, type ExportScope } from '../../../../lib/studio/editorial-export';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const runtimeEnv = await getRuntimeEnv();
  const snapshot = await getStudioSnapshot({
    env: runtimeEnv,
    devOrigin: url.origin,
  });

  const scopeParam = url.searchParams.get('scope');
  const scope: ExportScope =
    scopeParam === 'all' ? 'all' : scopeParam === 'story' ? 'story' : 'week';
  const weekStart = url.searchParams.get('weekStart');
  const storyId = url.searchParams.get('storyId');
  const format = url.searchParams.get('format') === 'json' ? 'json' : 'zip';

  try {
    const { zipBuffer, filename, report } = await buildEditorialExportPackage({
      snapshot,
      scope,
      weekStart,
      storyId,
      diManifestPath: runtimeEnv.DI_MEDIA_MANIFEST_PATH,
      diRoot: runtimeEnv.DI_ROOT,
    });

    if (format === 'json') {
      return new Response(`${JSON.stringify(report, null, 2)}\n`, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename.replace(/\.zip$/, '.json')}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    return new Response(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      },
    );
  }
};
