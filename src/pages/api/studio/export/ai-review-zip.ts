import fs from 'node:fs';
import path from 'node:path';
import type { APIRoute } from 'astro';
import { getRuntimeEnv } from '../../../../lib/studio/env';
import { getStudioSnapshot } from '../../../../lib/studio/notion-studio';
import { getDiMediaManifestForStudio } from '../../../../lib/studio/media-studio';
import { fetchNotionPageAttachment } from '../../../../lib/studio/notion-media-proxy';
import {
  buildStoryExportBundle,
  createBaseAiZipFiles,
  safeZipSegment,
} from '../../../../lib/studio/ai-review-export';
import { buildZipArchive } from '../../../../lib/studio/zip';

export const prerender = false;

export const GET: APIRoute = async ({ request, url }) => {
  const runtimeEnv = await getRuntimeEnv();
  const origin = new URL(request.url).origin;
  const snapshot = await getStudioSnapshot({ env: runtimeEnv, devOrigin: origin });
  const diMedia = await getDiMediaManifestForStudio(origin);

  const storyId = url.searchParams.get('storyId');
  let targetStories = [];

  if (storyId) {
    const found = snapshot.stories.find((s) => s.pageId === storyId || s.stableId === storyId);
    if (!found) {
      return new Response(JSON.stringify({ error: `Story "${storyId}" not found` }), {
        status: 404,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    targetStories = [found];
  } else {
    // Weekly publishing package: all non-synthetic stories with active platform drafts
    targetStories = snapshot.stories.filter((st) =>
      snapshot.calendar.some((c) => c.storyIds.includes(st.pageId) && c.status !== 'Archived'),
    );
  }

  const bundles = targetStories.map((st) => buildStoryExportBundle(snapshot, st, diMedia));
  const files = createBaseAiZipFiles(bundles);

  // Resolve and embed actual binary media bytes (never temporary URLs)
  const embeddedHashes = new Set<string>();
  const mediaManifest: Array<Record<string, unknown>> = [];

  for (const bundle of bundles) {
    for (const m of bundle.mediaItems) {
      if (m.notionPageId) {
        const res = await fetchNotionPageAttachment(m.notionPageId, {
          env: runtimeEnv,
          devOrigin: origin,
        }).catch(() => null);
        if (res?.ok && res.data && res.filename) {
          const key = res.sha256 || res.filename;
          if (!embeddedHashes.has(key)) {
            embeddedHashes.add(key);
            files.push({ name: `media/${res.filename}`, data: res.data });
          }
          mediaManifest.push({
            story: bundle.story.title,
            file: `media/${res.filename}`,
            title: m.title,
            alt: m.alt,
            status: m.status,
            sha256: res.sha256 || null,
            bytes: res.data.byteLength,
          });
        }
      } else if (m.localDiSha256 && !import.meta.env.PROD) {
        const diEntry = diMedia.find((d) => d.sha256 === m.localDiSha256);
        if (diEntry?.localAvailable) {
          const ext = path.extname(diEntry.file) || '.png';
          const filename = `${diEntry.sha256}${ext}`;
          let bytes: Uint8Array | null = null;
          const diPath = path.resolve(process.cwd(), '..', 'DeveloperIntelligence', diEntry.file);
          if (fs.existsSync(diPath)) {
            bytes = new Uint8Array(fs.readFileSync(diPath));
          } else if (import.meta.env.DEV) {
            const bridgeRes = await fetch(`${origin}/__studio/di-media-file?sha256=${diEntry.sha256}`).catch(() => null);
            if (bridgeRes?.ok) bytes = new Uint8Array(await bridgeRes.arrayBuffer());
          }
          if (bytes) {
            if (!embeddedHashes.has(diEntry.sha256)) {
              embeddedHashes.add(diEntry.sha256);
              files.push({ name: `media/${filename}`, data: bytes });
            }
            mediaManifest.push({
              story: bundle.story.title,
              file: `media/${filename}`,
              title: m.title,
              alt: diEntry.alt,
              provenance: diEntry.credit,
              status: diEntry.state,
              sha256: diEntry.sha256,
              bytes: bytes.byteLength,
            });
          }
        }
      }
    }
  }

  files.push({
    name: 'MEDIA_MANIFEST.json',
    data: `${JSON.stringify(mediaManifest, null, 2)}\n`,
  });

  const zipBytes = buildZipArchive(files);
  const downloadName = storyId
    ? `ai-review-${safeZipSegment(bundles[0]?.story.title || 'story', 'story')}.zip`
    : 'ai-review-weekly-package.zip';

  return new Response(zipBytes, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${downloadName}"`,
    },
  });
};
