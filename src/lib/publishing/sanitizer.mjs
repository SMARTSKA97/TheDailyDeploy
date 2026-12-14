import { Marked } from 'marked';
import { isPrivateOrLocalHost } from './contract.mjs';

/**
 * Escapes HTML special characters to prevent raw HTML injection.
 * @param {string} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Sanitizes a hyperlink href, blocking javascript:, data:, vbscript:, etc.
 * @param {string | null | undefined} href
 * @returns {string | null}
 */
export function sanitizeLinkHref(href) {
  if (!href || typeof href !== 'string') return null;
  const trimmed = href.trim();
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      return trimmed;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Sanitizes an image src. Allows local mirrored /media/ paths or public HTTPS URLs without query/fragment.
 * Blocks embedded data: URIs and private/local hosts.
 * @param {string | null | undefined} src
 * @returns {string | null}
 */
export function sanitizeImageSrc(src) {
  if (!src || typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (trimmed.startsWith('/media/')) {
    return trimmed;
  }
  if (!trimmed.startsWith('https://') || trimmed.includes('?') || trimmed.includes('#')) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (isPrivateOrLocalHost(parsed.hostname)) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

/**
 * Renders UTF-8 CommonMark to sanitized HTML.
 * Raw HTML blocks/inline tags are escaped per INTEGRATION_CONTRACT.md ("no HTML or embedded private images").
 * @param {string} markdown
 * @returns {string}
 */
export function sanitizeMarkdownToHtml(markdown) {
  if (typeof markdown !== 'string' || !markdown.trim()) {
    return '';
  }

  const renderer = {
    html({ text }) {
      return escapeHtml(text);
    },
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens);
      const safeHref = sanitizeLinkHref(href);
      if (!safeHref) {
        return text;
      }
      const isExternal = safeHref.startsWith('http://') || safeHref.startsWith('https://');
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      const relAttr = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a href="${escapeHtml(safeHref)}"${titleAttr}${relAttr}>${text}</a>`;
    },
    image({ href, title, text }) {
      const safeSrc = sanitizeImageSrc(href);
      if (!safeSrc) {
        return `<span class="blocked-media">[Blocked unreviewed image: ${escapeHtml(text || 'image')}]</span>`;
      }
      const altAttr = escapeHtml(text || '');
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      return `<img src="${escapeHtml(safeSrc)}" alt="${altAttr}"${titleAttr} loading="lazy" decoding="async" />`;
    },
  };

  const markedInstance = new Marked({
    gfm: true,
    breaks: false,
    renderer,
  });

  return String(markedInstance.parse(markdown));
}

/**
 * Estimates reading time in whole minutes (minimum 1).
 * @param {string} text
 * @returns {number}
 */
export function estimateReadingTimeMinutes(text) {
  if (typeof text !== 'string' || !text.trim()) return 1;
  const words = text.trim().split(/\s+/).length;
  return Math.max(1, Math.ceil(words / 200));
}
