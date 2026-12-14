import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { validateMediaUrl } from './contract.mjs';

const __dirname = import.meta.url ? path.dirname(fileURLToPath(import.meta.url)) : '';
const ROOT_DIR = __dirname ? path.resolve(__dirname, '..', '..', '..') : process.cwd();
const DEFAULT_MEDIA_DIR = path.join(ROOT_DIR, 'public', 'media', 'publications');
const MAX_MEDIA_BYTES = 10 * 1024 * 1024; // 10 MB

const EXT_FROM_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
};

function inferExtension(urlString, contentType = '') {
  const mime = contentType.split(';')[0].trim().toLowerCase();
  if (EXT_FROM_MIME[mime]) return EXT_FROM_MIME[mime];
  const pathname = new URL(urlString).pathname;
  const ext = path.extname(pathname).toLowerCase();
  if (['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.svg'].includes(ext)) {
    return ext === '.jpeg' ? '.jpg' : ext;
  }
  return '.bin';
}

/**
 * Synchronizes cleared media assets to durable local storage in public/media/publications/.
 * Validates every URL before any network fetch.
 *
 * @param {string} publicationId
 * @param {Array<{ id: string, url: string, alt: string }>} mediaItems
 * @param {{
 *   dryRun?: boolean,
 *   download?: boolean,
 *   mediaDir?: string,
 *   allowedMediaHosts?: string[] | null,
 *   fetchImpl?: typeof fetch
 * }} [options]
 * @returns {Promise<Array<{ id: string, url: string, localPath: string | null, alt: string, sha256: string | null }>>}
 */
export async function syncMediaAssets(publicationId, mediaItems, options = {}) {
  const {
    dryRun = false,
    download = true,
    mediaDir = DEFAULT_MEDIA_DIR,
    allowedMediaHosts = null,
    fetchImpl = globalThis.fetch,
  } = options;

  const synced = [];

  for (const item of mediaItems) {
    const check = validateMediaUrl(item.url, allowedMediaHosts);
    if (!check.valid) {
      throw new Error(`Rejected media asset ${item.id}: ${check.reason}`);
    }

    if (dryRun || !download) {
      synced.push({
        id: item.id,
        url: item.url,
        localPath: null,
        alt: item.alt,
        sha256: null,
      });
      continue;
    }

    const res = await fetchImpl(item.url, {
      method: 'GET',
      redirect: 'error',
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch media asset ${item.id} (${item.url}): HTTP ${res.status}`);
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('image/')) {
      throw new Error(`Rejected media asset ${item.id}: unexpected content-type "${contentType}"`);
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_MEDIA_BYTES) {
      throw new Error(`Rejected media asset ${item.id}: size ${buffer.byteLength} bytes out of bounds`);
    }

    const ext = inferExtension(item.url, contentType);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const pubDir = path.join(mediaDir, publicationId);
    fs.mkdirSync(pubDir, { recursive: true });

    const filename = `${item.id}-${sha256.slice(0, 12)}${ext}`;
    const targetPath = path.join(pubDir, filename);
    if (!fs.existsSync(targetPath)) {
      fs.writeFileSync(targetPath, buffer);
    }

    synced.push({
      id: item.id,
      url: item.url,
      localPath: `/media/publications/${publicationId}/${filename}`,
      alt: item.alt,
      sha256,
    });
  }

  return synced;
}
