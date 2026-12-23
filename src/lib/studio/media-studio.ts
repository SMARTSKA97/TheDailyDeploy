import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { validateMediaUrl } from '../publishing/contract.mjs';

export interface DiMediaManifestEntry {
  topic: string;
  file: string;
  sha256: string;
  credit: string;
  alt: string;
  state: string;
  url: string | null;
  proposedPath: string;
  localAvailable: boolean;
}

const DI_ROOT = path.resolve(process.cwd(), '..', 'DeveloperIntelligence');
const DI_VOICE_MANIFEST = path.join(DI_ROOT, 'editorial-media', 'voice', 'manifest.json');

/**
 * Reads DeveloperIntelligence/editorial-media/voice/manifest.json in local dev (read-only).
 * Never assumes remote availability when url is null.
 */
export function loadDeveloperIntelligenceMediaManifest(
  manifestPath = process.env?.DI_MEDIA_MANIFEST_PATH || DI_VOICE_MANIFEST,
  diRoot = process.env?.DI_ROOT || DI_ROOT,
  allowInProd = false,
): DiMediaManifestEntry[] {
  if ((import.meta.env?.PROD && !allowInProd) || !fs.existsSync(manifestPath)) {
    return [];
  }
  try {
    const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (!Array.isArray(raw)) return [];
    const allowedRoot = path.resolve(diRoot);
    return raw.map((item: any) => {
      const rel = String(item.file || '');
      const resolved = path.resolve(allowedRoot, rel);
      const insideRoot =
        resolved === allowedRoot || resolved.startsWith(`${allowedRoot}${path.sep}`);
      return {
        topic: String(item.topic || ''),
        file: rel,
        sha256: String(item.sha256 || ''),
        credit: String(item.credit || ''),
        alt: String(item.alt || ''),
        state: String(item.state || 'Private'),
        url: typeof item.url === 'string' ? item.url : null,
        proposedPath: String(item.proposedPath || ''),
        localAvailable: Boolean(rel) && insideRoot && fs.existsSync(resolved),
      };
    });
  } catch {
    return [];
  }
}

export const MAX_STUDIO_MEDIA_BYTES = 10 * 1024 * 1024;

export const ALLOWED_MEDIA_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/svg+xml',
]);

export async function getDiMediaManifestForStudio(devOrigin?: string): Promise<DiMediaManifestEntry[]> {
  if (import.meta.env?.PROD) return [];
  const direct = loadDeveloperIntelligenceMediaManifest();
  if (direct.length > 0) return direct;
  if (import.meta.env?.DEV && devOrigin && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(devOrigin)) {
    try {
      const bridgeSecret = typeof process !== 'undefined' ? process.env?.DD_DEV_BRIDGE_SECRET : undefined;
      const res = await fetch(`${devOrigin}/__studio/di-media`, {
        headers: bridgeSecret ? { 'X-DD-Bridge-Secret': bridgeSecret } : {},
      });
      if (res.ok) return (await res.json()) as DiMediaManifestEntry[];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Verifies raster image magic bytes to prevent spoofed file extensions/MIME types.
 */
export function verifyImageMagicBytes(mimeType: string, buf: Buffer): boolean {
  if (buf.byteLength < 4) return false;
  if (mimeType === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/gif') {
    const hdr = buf.subarray(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  if (mimeType === 'image/webp') {
    return (
      buf.byteLength >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'image/avif') {
    return buf.byteLength >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (mimeType === 'image/svg+xml') {
    const head = buf.subarray(0, 512).toString('utf8').toLowerCase();
    return head.includes('<svg');
  }
  return false;
}

/**
 * Sanitizes SVG markup by stripping active script/foreignObject elements,
 * inline on* event handlers, and javascript:/data: URIs.
 */
export function sanitizeSvgContent(svgText: string): string {
  return svgText
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:href|xlink:href)\s*=\s*(?:"\s*(?:javascript|data):[^"]*"|'\s*(?:javascript|data):[^']*')/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '');
}

/**
 * Validates an uploaded media buffer and returns content-addressed metadata.
 */
export function validateStudioUpload(params: {
  mimeType: string;
  data: Buffer;
}): { ok: boolean; sha256?: string; sanitizedBuffer?: Buffer; error?: string } {
  const { mimeType, data } = params;
  if (!ALLOWED_MEDIA_MIME_TYPES.has(mimeType)) {
    return { ok: false, error: `Unsupported media type "${mimeType}"` };
  }
  if (!data || data.byteLength === 0 || data.byteLength > MAX_STUDIO_MEDIA_BYTES) {
    return { ok: false, error: `Media size must be between 1 byte and ${MAX_STUDIO_MEDIA_BYTES} bytes` };
  }
  if (!verifyImageMagicBytes(mimeType, data)) {
    return { ok: false, error: `File contents do not match declared MIME type "${mimeType}"` };
  }

  let finalBuf = data;
  if (mimeType === 'image/svg+xml') {
    const cleaned = sanitizeSvgContent(data.toString('utf8'));
    if (!cleaned.toLowerCase().includes('<svg')) {
      return { ok: false, error: 'Sanitized SVG does not contain a valid <svg> root element' };
    }
    finalBuf = Buffer.from(cleaned, 'utf8');
  }

  const sha256 = crypto.createHash('sha256').update(finalBuf).digest('hex');
  return { ok: true, sha256, sanitizedBuffer: finalBuf };
}

/**
 * Validates whether a Media Library item can be marked Cleared for public publication.
 */
export function validateMediaClearance(assetUrl: string | null | undefined, alt: string | null | undefined): {
  ok: boolean;
  error?: string;
} {
  if (!alt || !alt.trim()) {
    return { ok: false, error: 'Alt text is required before clearing media for public use' };
  }
  if (!assetUrl) {
    return { ok: false, error: 'An immutable public HTTPS Asset URL is required before clearing media' };
  }
  const urlCheck = validateMediaUrl(assetUrl);
  if (!urlCheck.valid) {
    return { ok: false, error: urlCheck.reason };
  }
  return { ok: true };
}

/**
 * Splits long text into X/Twitter thread chunks (<= 280 chars each) respecting word boundaries.
 */
export function splitIntoXThread(text: string, maxChars = 270): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= 280) return [clean];

  const paragraphs = clean.split(/\n{2,}/);
  const tweets: string[] = [];
  let current = '';

  for (const para of paragraphs) {
    const candidate = current ? `${current}\n\n${para}` : para;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) tweets.push(current);
      if (para.length <= maxChars) {
        current = para;
      } else {
        const words = para.split(/\s+/);
        current = '';
        for (const w of words) {
          const next = current ? `${current} ${w}` : w;
          if (next.length <= maxChars) {
            current = next;
          } else {
            if (current) tweets.push(current);
            current = w;
          }
        }
      }
    }
  }
  if (current) tweets.push(current);
  return tweets.map((t, idx) => `${idx + 1}/${tweets.length} ${t}`);
}
