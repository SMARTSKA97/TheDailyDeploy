import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isPrivateOrLocalHost } from '../publishing/contract.mjs';
import {
  ALLOWED_MEDIA_MIME_TYPES,
  MAX_STUDIO_MEDIA_BYTES,
  loadDeveloperIntelligenceMediaManifest,
  sanitizeSvgContent,
  verifyImageMagicBytes,
  type DiMediaManifestEntry,
} from './media-studio.ts';
import { getKolkataWeekWindow, isInKolkataWeek } from './week-helpers.ts';
import { buildZipArchive, type ZipInputEntry } from './zip-writer.ts';

export type ExportScope = 'week' | 'all' | 'story';

export interface MediaManifestItem {
  id: string;
  zipPath: string;
  filename: string;
  mimeType: string;
  bytes: number;
  sha256: string;
  alt: string;
  caption: string;
  provenance: {
    source: 'notion-attachment' | 'notion-url' | 'di-manifest';
    credit: string;
    notionMediaPageId: string | null;
    originalFilename: string | null;
    state: string;
    redactedSignedUrl: boolean;
  };
  storyIds: string[];
  storySlugs: string[];
}

export interface MissingMediaItem {
  id: string;
  title: string;
  storyIds: string[];
  reason: string;
  source: string;
}

const EXT_FROM_MIME: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
};

const MIME_FROM_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

function sanitizeUrlForExport(rawUrl: string | null | undefined): { safeUrl: string | null; redacted: boolean } {
  if (!rawUrl || typeof rawUrl !== 'string') return { safeUrl: null, redacted: false };
  try {
    const parsed = new URL(rawUrl);
    const isSignedNotion =
      parsed.hostname.includes('amazonaws.com') ||
      parsed.hostname.includes('notion-static.com') ||
      parsed.search.includes('X-Amz-') ||
      parsed.search.includes('Signature=') ||
      parsed.search.includes('token=');
    if (isSignedNotion || parsed.search.length > 0) {
      return { safeUrl: null, redacted: true };
    }
    return { safeUrl: rawUrl, redacted: false };
  } catch {
    return { safeUrl: null, redacted: true };
  }
}

function inferMimeFromNameOrUrl(nameOrUrl: string, headerContentType = ''): string {
  const headerMime = headerContentType.split(';')[0].trim().toLowerCase();
  if (ALLOWED_MEDIA_MIME_TYPES.has(headerMime)) return headerMime;
  try {
    const pathname = nameOrUrl.startsWith('http') ? new URL(nameOrUrl).pathname : nameOrUrl;
    const ext = path.extname(pathname).toLowerCase();
    if (MIME_FROM_EXT[ext]) return MIME_FROM_EXT[ext];
  } catch {
    // ignore
  }
  return '';
}

async function downloadAndValidateMedia(
  url: string,
  fetchImpl: typeof fetch,
  fallbackName: string,
): Promise<{ buffer: Buffer; mimeType: string; sha256: string }> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Invalid media URL');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Media URL must use HTTPS');
  }
  if (isPrivateOrLocalHost(parsed.hostname)) {
    throw new Error(`Blocked private/local media host "${parsed.hostname}"`);
  }

  const res = await fetchImpl(url, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching attachment`);
  }

  const declaredLen = Number(res.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLen) && declaredLen > MAX_STUDIO_MEDIA_BYTES) {
    throw new Error(`Media exceeds ${MAX_STUDIO_MEDIA_BYTES} bytes`);
  }

  const rawBuf = Buffer.from(await res.arrayBuffer());
  if (rawBuf.byteLength === 0 || rawBuf.byteLength > MAX_STUDIO_MEDIA_BYTES) {
    throw new Error(`Media size (${rawBuf.byteLength} bytes) out of bounds`);
  }

  const mimeType = inferMimeFromNameOrUrl(fallbackName || url, res.headers.get('content-type') || '');
  if (!ALLOWED_MEDIA_MIME_TYPES.has(mimeType)) {
    throw new Error(`Unsupported media type "${mimeType || 'unknown'}"`);
  }
  if (!verifyImageMagicBytes(mimeType, rawBuf)) {
    throw new Error(`File signature mismatch for ${mimeType}`);
  }

  const finalBuf =
    mimeType === 'image/svg+xml' ? Buffer.from(sanitizeSvgContent(rawBuf.toString('utf8')), 'utf8') : rawBuf;
  const sha256 = crypto.createHash('sha256').update(finalBuf).digest('hex');
  return { buffer: finalBuf, mimeType, sha256 };
}

function slugifyStory(story: any): string {
  const base = (story.slug || story.title || story.stableId || story.pageId || 'story')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'story';
}

export interface EditorialExportOptions {
  snapshot: any;
  scope?: ExportScope;
  weekStart?: string | null;
  storyId?: string | null;
  diManifestPath?: string;
  diRoot?: string;
  diEntries?: DiMediaManifestEntry[];
  fetchImpl?: typeof fetch;
  now?: Date;
}

export async function buildEditorialExportPackage(options: EditorialExportOptions): Promise<{
  zipBuffer: Buffer;
  filename: string;
  report: {
    exportedAt: string;
    timezone: string;
    scope: ExportScope;
    weekStart: string;
    weekEnd: string;
    storyCount: number;
    draftCount: number;
    mediaCount: number;
    missingMediaCount: number;
    stories: any[];
    drafts: any[];
    mediaManifest: MediaManifestItem[];
    missingMedia: MissingMediaItem[];
  };
}> {
  const {
    snapshot,
    scope = 'week',
    weekStart = null,
    storyId = null,
    diManifestPath,
    diRoot = process.env?.DI_ROOT || path.resolve(process.cwd(), '..', 'DeveloperIntelligence'),
    diEntries,
    fetchImpl = globalThis.fetch,
    now = new Date(),
  } = options;

  const weekWindow = getKolkataWeekWindow(weekStart, now);
  const allStories = (snapshot?.stories || []).filter((s: any) => !s.synthetic && s.status !== 'Archived');
  const allCalendar = (snapshot?.calendar || []).filter((c: any) => !c.synthetic && c.status !== 'Archived');
  const allPubs = (snapshot?.publications || []).filter((p: any) => !p.synthetic && p.status !== 'Archived');
  const allMedia = (snapshot?.media || []).filter((m: any) => !m.synthetic && m.status !== 'Archived');

  // 1. Select stories strictly according to scope
  let selectedStories: any[] = [];
  if (scope === 'story') {
    if (!storyId) {
      throw new Error('storyId is required when scope=story');
    }
    selectedStories = allStories.filter(
      (s: any) => s.pageId === storyId || s.stableId === storyId || s.slug === storyId,
    );
  } else if (scope === 'week') {
    const weekCal = allCalendar.filter((c: any) => isInKolkataWeek(c.dueAt, weekWindow));
    const weekPub = allPubs.filter((p: any) => isInKolkataWeek(p.dueAt, weekWindow));
    const weekStoryIds = new Set([
      ...weekCal.flatMap((c: any) => c.storyIds || []),
      ...weekPub.flatMap((p: any) => p.storyIds || []),
    ]);
    selectedStories = allStories.filter(
      (s: any) => weekStoryIds.has(s.pageId) || isInKolkataWeek(s.developedAt || s.dueAt, weekWindow),
    );
  } else {
    selectedStories = allStories;
  }

  const selectedStoryIds = new Set(selectedStories.map((s: any) => s.pageId));
  const storySlugById = new Map(selectedStories.map((s: any) => [s.pageId, slugifyStory(s)]));

  // 2. Select drafts linked to selected stories (and in week when scope=week)
  const matchesDraftScope = (d: any) => {
    const linkedToStory = (d.storyIds || []).some((sid: string) => selectedStoryIds.has(sid));
    if (!linkedToStory) return false;
    if (scope === 'week') {
      return isInKolkataWeek(d.dueAt, weekWindow);
    }
    return true;
  };

  const selectedCalendar = allCalendar.filter(matchesDraftScope);
  const selectedPubs = allPubs.filter(matchesDraftScope);

  const drafts = [
    ...selectedPubs.map((p: any) => ({
      id: p.stableId || p.pageId,
      notionPageId: p.pageId,
      kind: 'publication',
      platform: 'Daily Deploy',
      storyIds: p.storyIds || [],
      slug: p.slug || '',
      title: p.title,
      status: p.status || 'Draft',
      revision: p.revision ?? 1,
      approvedRevision: p.approvedRevision ?? null,
      publicApproval: Boolean(p.publicApproval),
      dueAt: p.dueAt || null,
      markdown: p.markdown || '',
      mediaIds: p.mediaIds || [],
    })),
    ...selectedCalendar.map((c: any) => ({
      id: c.stableId || c.pageId,
      notionPageId: c.pageId,
      kind: 'calendar',
      platform: c.platform || 'Social',
      storyIds: c.storyIds || [],
      title: c.title,
      status: c.status || 'Draft',
      revision: c.revision ?? 1,
      approvedRevision: c.approvedRevision ?? null,
      publicApproval: Boolean(c.publicApproval),
      dueAt: c.dueAt || null,
      markdown: c.markdown || '',
      mediaIds: c.mediaIds || [],
    })),
  ];

  // 3. Resolve media associations for selected stories & drafts
  const diManifest =
    diEntries ??
    loadDeveloperIntelligenceMediaManifest(
      diManifestPath,
      diRoot,
      true,
    );

  const mediaById = new Map<string, any>(allMedia.map((m: any) => [m.pageId, m]));
  const mediaStoryMap = new Map<string, Set<string>>();

  const addMediaStoryAssoc = (mediaId: string, sid: string) => {
    if (!selectedStoryIds.has(sid)) return;
    if (!mediaStoryMap.has(mediaId)) mediaStoryMap.set(mediaId, new Set());
    mediaStoryMap.get(mediaId)!.add(sid);
  };

  for (const s of selectedStories) {
    for (const mid of s.mediaIds || []) addMediaStoryAssoc(mid, s.pageId);
  }
  for (const d of [...selectedPubs, ...selectedCalendar]) {
    for (const mid of d.mediaIds || []) {
      for (const sid of d.storyIds || []) addMediaStoryAssoc(mid, sid);
    }
  }
  for (const m of allMedia) {
    for (const sid of m.storyIds || []) addMediaStoryAssoc(m.pageId, sid);
  }

  const mediaManifest: MediaManifestItem[] = [];
  const missingMedia: MissingMediaItem[] = [];
  const zipEntries: ZipInputEntry[] = [];
  const seenMediaKeys = new Set<string>();

  // 3a. Process Notion Media Library records
  for (const [mediaPageId, storySet] of mediaStoryMap.entries()) {
    const m = mediaById.get(mediaPageId);
    const storyIds = [...storySet];
    if (!m) {
      missingMedia.push({
        id: mediaPageId,
        title: '(Unknown Notion Media)',
        storyIds,
        reason: 'Referenced media page not found in snapshot (archived, synthetic, or missing)',
        source: 'notion-media-relation',
      });
      continue;
    }

    const attachments: Array<{ url: string; name: string; kind: string }> = [
      ...(Array.isArray(m.notionAttachments) ? m.notionAttachments : []),
      ...(m.assetUrl ? [{ url: m.assetUrl, name: m.title || 'asset', kind: 'external' }] : []),
    ];

    if (attachments.length === 0) {
      // Fallback: check DI manifest by sha256 or topic match
      const diMatch = diManifest.find(
        (di) => (m.sha256 && di.sha256 === m.sha256) || (m.stableId && di.topic === m.stableId),
      );
      if (diMatch && diMatch.localAvailable) {
        const resolved = path.resolve(diRoot, diMatch.file);
        const rawBuf = fs.readFileSync(resolved);
        const mimeType = inferMimeFromNameOrUrl(diMatch.file);
        if (ALLOWED_MEDIA_MIME_TYPES.has(mimeType) && verifyImageMagicBytes(mimeType, rawBuf)) {
          const buf =
            mimeType === 'image/svg+xml'
              ? Buffer.from(sanitizeSvgContent(rawBuf.toString('utf8')), 'utf8')
              : rawBuf;
          const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
          const ext = EXT_FROM_MIME[mimeType] || '.bin';
          const id = m.stableId || m.pageId;
          const filename = `${id}-${sha256.slice(0, 12)}${ext}`;
          const zipPath = `media/${filename}`;
          if (!seenMediaKeys.has(zipPath)) {
            seenMediaKeys.add(zipPath);
            zipEntries.push({ name: zipPath, data: buf });
            mediaManifest.push({
              id,
              zipPath,
              filename,
              mimeType,
              bytes: buf.byteLength,
              sha256,
              alt: m.alt || diMatch.alt || m.title,
              caption: m.caption || '',
              provenance: {
                source: 'di-manifest',
                credit: m.credit || diMatch.credit || 'Developer Intelligence',
                notionMediaPageId: m.pageId,
                originalFilename: path.basename(diMatch.file),
                state: m.state || m.status || diMatch.state || 'Private',
                redactedSignedUrl: false,
              },
              storyIds,
              storySlugs: storyIds.map((sid) => storySlugById.get(sid) || sid),
            });
          }
          continue;
        }
      }

      missingMedia.push({
        id: m.stableId || m.pageId,
        title: m.title,
        storyIds,
        reason: 'No downloadable attachment URL or local Developer Intelligence file found',
        source: 'notion-media-record',
      });
      continue;
    }

    let downloaded = false;
    let lastError = 'Unknown download failure';
    for (const att of attachments) {
      try {
        const { buffer, mimeType, sha256 } = await downloadAndValidateMedia(att.url, fetchImpl, att.name);
        const ext = EXT_FROM_MIME[mimeType] || '.bin';
        const id = m.stableId || m.pageId;
        const filename = `${id}-${sha256.slice(0, 12)}${ext}`;
        const zipPath = `media/${filename}`;
        const { redacted } = sanitizeUrlForExport(att.url);

        if (!seenMediaKeys.has(zipPath)) {
          seenMediaKeys.add(zipPath);
          zipEntries.push({ name: zipPath, data: buffer });
          mediaManifest.push({
            id,
            zipPath,
            filename,
            mimeType,
            bytes: buffer.byteLength,
            sha256,
            alt: m.alt || m.title,
            caption: m.caption || '',
            provenance: {
              source: att.kind === 'file' ? 'notion-attachment' : 'notion-url',
              credit: m.credit || 'Notion Media Library',
              notionMediaPageId: m.pageId,
              originalFilename: att.name || null,
              state: m.state || m.status || 'Private',
              redactedSignedUrl: redacted,
            },
            storyIds,
            storySlugs: storyIds.map((sid) => storySlugById.get(sid) || sid),
          });
        }
        downloaded = true;
        break;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    if (!downloaded) {
      missingMedia.push({
        id: m.stableId || m.pageId,
        title: m.title,
        storyIds,
        reason: lastError,
        source: 'notion-attachment',
      });
    }
  }

  // 3b. Also resolve direct Story Notion attachments & matching Developer Intelligence manifest items
  for (const s of selectedStories) {
    for (const att of s.notionAttachments || []) {
      try {
        const { buffer, mimeType, sha256 } = await downloadAndValidateMedia(att.url, fetchImpl, att.name);
        const ext = EXT_FROM_MIME[mimeType] || '.bin';
        const id = `${s.stableId || s.pageId}-${sha256.slice(0, 8)}`;
        const filename = `${id}-${sha256.slice(0, 12)}${ext}`;
        const zipPath = `media/${filename}`;
        const { redacted } = sanitizeUrlForExport(att.url);

        if (!seenMediaKeys.has(zipPath)) {
          seenMediaKeys.add(zipPath);
          zipEntries.push({ name: zipPath, data: buffer });
          mediaManifest.push({
            id,
            zipPath,
            filename,
            mimeType,
            bytes: buffer.byteLength,
            sha256,
            alt: s.title,
            caption: '',
            provenance: {
              source: 'notion-attachment',
              credit: 'Notion Story Attachment',
              notionMediaPageId: null,
              originalFilename: att.name || null,
              state: 'Private',
              redactedSignedUrl: redacted,
            },
            storyIds: [s.pageId],
            storySlugs: [slugifyStory(s)],
          });
        }
      } catch (err) {
        missingMedia.push({
          id: `${s.pageId}:${att.name}`,
          title: att.name,
          storyIds: [s.pageId],
          reason: err instanceof Error ? err.message : String(err),
          source: 'story-notion-attachment',
        });
      }
    }

    const storyHay = `${s.title || ''} ${s.markdown || ''}`.toLowerCase();
    for (const di of diManifest) {
      if (!di.topic || !storyHay.includes(di.topic.toLowerCase())) continue;
      if (di.localAvailable) {
        const resolved = path.resolve(diRoot, di.file);
        const rawBuf = fs.readFileSync(resolved);
        const mimeType = inferMimeFromNameOrUrl(di.file);
        if (!ALLOWED_MEDIA_MIME_TYPES.has(mimeType) || !verifyImageMagicBytes(mimeType, rawBuf)) {
          missingMedia.push({
            id: di.sha256 || di.file,
            title: di.topic,
            storyIds: [s.pageId],
            reason: `Invalid or unsupported DI media file "${di.file}"`,
            source: 'di-manifest',
          });
          continue;
        }
        const buf =
          mimeType === 'image/svg+xml'
            ? Buffer.from(sanitizeSvgContent(rawBuf.toString('utf8')), 'utf8')
            : rawBuf;
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        const ext = EXT_FROM_MIME[mimeType] || '.bin';
        const filename = `di-${sha256.slice(0, 12)}${ext}`;
        const zipPath = `media/${filename}`;
        if (!seenMediaKeys.has(zipPath)) {
          seenMediaKeys.add(zipPath);
          zipEntries.push({ name: zipPath, data: buf });
          mediaManifest.push({
            id: di.sha256 || filename,
            zipPath,
            filename,
            mimeType,
            bytes: buf.byteLength,
            sha256,
            alt: di.alt || di.topic,
            caption: di.topic,
            provenance: {
              source: 'di-manifest',
              credit: di.credit || 'Developer Intelligence',
              notionMediaPageId: null,
              originalFilename: path.basename(di.file),
              state: di.state || 'Private',
              redactedSignedUrl: false,
            },
            storyIds: [s.pageId],
            storySlugs: [slugifyStory(s)],
          });
        }
      } else if (di.url) {
        try {
          const { buffer, mimeType, sha256 } = await downloadAndValidateMedia(di.url, fetchImpl, di.file || di.topic);
          const ext = EXT_FROM_MIME[mimeType] || '.bin';
          const filename = `di-${sha256.slice(0, 12)}${ext}`;
          const zipPath = `media/${filename}`;
          const { redacted } = sanitizeUrlForExport(di.url);
          if (!seenMediaKeys.has(zipPath)) {
            seenMediaKeys.add(zipPath);
            zipEntries.push({ name: zipPath, data: buffer });
            mediaManifest.push({
              id: di.sha256 || filename,
              zipPath,
              filename,
              mimeType,
              bytes: buffer.byteLength,
              sha256,
              alt: di.alt || di.topic,
              caption: di.topic,
              provenance: {
                source: 'di-manifest',
                credit: di.credit || 'Developer Intelligence',
                notionMediaPageId: null,
                originalFilename: di.file ? path.basename(di.file) : null,
                state: di.state || 'Private',
                redactedSignedUrl: redacted,
              },
              storyIds: [s.pageId],
              storySlugs: [slugifyStory(s)],
            });
          }
        } catch (err) {
          missingMedia.push({
            id: di.sha256 || di.file || di.topic,
            title: di.topic,
            storyIds: [s.pageId],
            reason: err instanceof Error ? err.message : String(err),
            source: 'di-manifest',
          });
        }
      } else {
        missingMedia.push({
          id: di.sha256 || di.file || di.topic,
          title: di.topic,
          storyIds: [s.pageId],
          reason: `Local DI file "${di.file}" is unavailable and no URL is configured`,
          source: 'di-manifest',
        });
      }
    }
  }

  const sanitizedStories = selectedStories.map((s: any) => ({
    id: s.stableId || s.pageId,
    notionPageId: s.pageId,
    slug: slugifyStory(s),
    title: s.title,
    status: s.status || 'Draft',
    revision: s.revision ?? 1,
    developedAt: s.developedAt || null,
    markdown: s.markdown || '',
    mediaIds: mediaManifest
      .filter((mm) => mm.storyIds.includes(s.pageId))
      .map((mm) => mm.id),
  }));

  const report = {
    exportedAt: now.toISOString(),
    timezone: 'Asia/Kolkata',
    scope,
    weekStart: weekWindow.weekStart,
    weekEnd: weekWindow.weekEnd,
    storyCount: sanitizedStories.length,
    draftCount: drafts.length,
    mediaCount: mediaManifest.length,
    missingMediaCount: missingMedia.length,
    stories: sanitizedStories,
    drafts,
    mediaManifest,
    missingMedia,
  };

  for (const s of sanitizedStories) {
    zipEntries.push({
      name: `stories/${s.slug}.md`,
      data: `# ${s.title}\n\n${s.markdown}\n`,
    });
  }

  zipEntries.push(
    {
      name: 'EXPORT_REPORT.json',
      data: `${JSON.stringify(
        {
          exportedAt: report.exportedAt,
          timezone: report.timezone,
          scope: report.scope,
          weekStart: report.weekStart,
          weekEnd: report.weekEnd,
          storyCount: report.storyCount,
          draftCount: report.draftCount,
          mediaCount: report.mediaCount,
          missingMediaCount: report.missingMediaCount,
          missingMedia: report.missingMedia,
        },
        null,
        2,
      )}\n`,
    },
    { name: 'STORIES.json', data: `${JSON.stringify(sanitizedStories, null, 2)}\n` },
    { name: 'DRAFTS.json', data: `${JSON.stringify(drafts, null, 2)}\n` },
    { name: 'MEDIA_MANIFEST.json', data: `${JSON.stringify(mediaManifest, null, 2)}\n` },
  );

  const zipBuffer = buildZipArchive(zipEntries, now);
  const filename =
    scope === 'story'
      ? `daily-deploy-story-${sanitizedStories[0]?.slug || storyId}.zip`
      : scope === 'all'
        ? 'daily-deploy-full-reserve.zip'
        : `daily-deploy-week-${weekWindow.weekStart}.zip`;

  return { zipBuffer, filename, report };
}
