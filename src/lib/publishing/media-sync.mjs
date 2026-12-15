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

const ALLOWED_IMAGE_MIMES = new Set(Object.keys(EXT_FROM_MIME));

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

function verifyImageSignature(mime, buf) {
  if (!buf || buf.byteLength < 4) return false;
  if (mime === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/gif') {
    const hdr = buf.subarray(0, 4).toString('ascii');
    return hdr === 'GIF8';
  }
  if (mime === 'image/webp') {
    return (
      buf.byteLength >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mime === 'image/avif') {
    return buf.byteLength >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (mime === 'image/svg+xml') {
    const text = buf.toString('utf8').trimStart().toLowerCase();
    return text.startsWith('<svg') || text.startsWith('<?xml');
  }
  return false;
}

function sanitizeSvgBuffer(buf) {
  let svg = buf.toString('utf8');
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*(?:"\s*(?:javascript|data:text\/html)[^"]*"|'\s*(?:javascript|data:text\/html)[^']*')/gi, '$1="#"');
  if (!/<svg[\s>]/i.test(svg)) {
    throw new Error('Rejected SVG media asset: invalid root <svg> element after sanitization');
  }
  return Buffer.from(svg, 'utf8');
}

async function readResponseWithByteLimit(res, maxBytes, itemId) {
  const declaredLen = Number(res.headers?.get?.('content-length') || 0);
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    throw new Error(`Rejected media asset ${itemId}: content-length ${declaredLen} exceeds ${maxBytes} bytes`);
  }

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      total += chunk.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // ignore cancel errors
        }
        throw new Error(`Rejected media asset ${itemId}: size exceeds ${maxBytes} bytes`);
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.byteLength > maxBytes) {
    throw new Error(`Rejected media asset ${itemId}: size ${buffer.byteLength} bytes out of bounds`);
  }
  return buffer;
}

/**
 * Synchronizes cleared media assets either to a staging directory (stageDir) or directly to public/media/publications/.
 * Validates URLs, MIME allowlist, streamed byte limits, magic bytes, and SVG sanitization.
 */
export async function syncMediaAssets(publicationId, mediaItems, options = {}) {
  const {
    dryRun = false,
    download = true,
    mediaDir = DEFAULT_MEDIA_DIR,
    stageDir = null,
    allowedMediaHosts = null,
    fetchImpl = globalThis.fetch,
  } = options;

  const synced = [];
  const writeRoot = stageDir || mediaDir;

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
        stagedPath: null,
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

    const rawContentType = res.headers.get('content-type') || '';
    const mime = rawContentType.split(';')[0].trim().toLowerCase();
    if (!ALLOWED_IMAGE_MIMES.has(mime)) {
      throw new Error(`Rejected media asset ${item.id}: disallowed content-type "${rawContentType}"`);
    }

    let buffer = await readResponseWithByteLimit(res, MAX_MEDIA_BYTES, item.id);
    if (buffer.byteLength === 0) {
      throw new Error(`Rejected media asset ${item.id}: empty response body`);
    }
    if (!verifyImageSignature(mime, buffer)) {
      throw new Error(`Rejected media asset ${item.id}: file signature does not match ${mime}`);
    }
    if (mime === 'image/svg+xml') {
      buffer = sanitizeSvgBuffer(buffer);
    }

    const ext = inferExtension(item.url, rawContentType);
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const pubDir = path.join(writeRoot, publicationId);
    fs.mkdirSync(pubDir, { recursive: true });

    const filename = `${item.id}-${sha256.slice(0, 12)}${ext}`;
    const targetPath = path.join(pubDir, filename);
    if (!fs.existsSync(targetPath)) {
      const tmpPath = `${targetPath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
      fs.writeFileSync(tmpPath, buffer);
      fs.renameSync(tmpPath, targetPath);
    }

    synced.push({
      id: item.id,
      url: item.url,
      localPath: `/media/publications/${publicationId}/${filename}`,
      stagedPath: stageDir ? targetPath : null,
      filename,
      alt: item.alt,
      sha256,
    });
  }

  return synced;
}

export function promoteStagedMedia(publicationId, stagedItems, mediaDir = DEFAULT_MEDIA_DIR) {
  const finalPubDir = path.join(mediaDir, publicationId);
  for (const item of stagedItems) {
    if (!item.stagedPath || !fs.existsSync(item.stagedPath)) continue;
    fs.mkdirSync(finalPubDir, { recursive: true });
    const finalPath = path.join(finalPubDir, item.filename || path.basename(item.stagedPath));
    if (!fs.existsSync(finalPath)) {
      fs.renameSync(item.stagedPath, finalPath);
    } else {
      fs.unlinkSync(item.stagedPath);
    }
  }
  return stagedItems.map(({ stagedPath: _staged, filename: _fn, ...rest }) => rest);
}

export function cleanupStagedMedia(stageDir) {
  if (stageDir && fs.existsSync(stageDir)) {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}
