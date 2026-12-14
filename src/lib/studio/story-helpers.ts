/**
 * Extracts the internal story-selection score (e.g. "82/100") from Developer Intelligence
 * Engineering Stories metadata without misrepresenting it as publication quality.
 */
export function extractStorySelectionScore(markdown: string | null | undefined): string | null {
  if (!markdown) return null;
  const firstLine = markdown.split(/\r?\n/, 1)[0] || '';
  const match = /\b(\d{1,3}\/100)\b/.exec(firstLine);
  return match ? match[1] : null;
}

/**
 * Orders platform variants in editorial priority order.
 */
const PLATFORM_ORDER = [
  'Daily Deploy',
  'LinkedIn',
  'X',
  'Facebook',
  'DEV Community',
  'Hashnode',
  'Reddit',
];

export function sortPlatformVariants<T extends { platform?: string | null }>(variants: T[]): T[] {
  return [...variants].sort((a, b) => {
    const ia = PLATFORM_ORDER.indexOf(a.platform || '');
    const ib = PLATFORM_ORDER.indexOf(b.platform || '');
    const ra = ia === -1 ? 999 : ia;
    const rb = ib === -1 ? 999 : ib;
    return ra - rb;
  });
}
