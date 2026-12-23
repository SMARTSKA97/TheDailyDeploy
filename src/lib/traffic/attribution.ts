// Fixed public allowlists for Daily Deploy visitor attribution.
// No arbitrary free-text labels enter the Neon Postgres traffic table.
export const campaigns = ['launch', 'journal_update', 'release_note', 'rss'] as const;
export const media = ['social', 'organic', 'referral', 'email', 'rss', 'profile', 'post'] as const;

const platforms: Array<[string, ...string[]]> = [
  ['LinkedIn', 'linkedin.com', 'lnkd.in'],
  ['GitHub', 'github.com'],
  ['X', 'x.com', 'twitter.com', 't.co'],
  ['Reddit', 'reddit.com'],
  ['YouTube', 'youtube.com', 'youtu.be'],
  ['Google', 'google.com', 'google.co.in'],
  ['Bing', 'bing.com'],
  ['DuckDuckGo', 'duckduckgo.com'],
];

export const sources = [
  ...platforms.map(([name]) => name),
  'Direct',
  'Search',
  'Social',
  'Referral',
  'Internal',
  'RSS',
  'Other',
] as const;

export const hosts = platforms.flatMap(([, ...domains]) => domains);

export const allowedClickLabels = [
  'GitHub',
  'RSS',
  'Source',
  'Demo',
  'Changelog',
  'Roadmap',
] as const;

export const feedbackTopics = [
  'Useful / clear',
  'Outdated information',
  'Broken link',
  'Suggestion',
] as const;

export function channelFor(name: string): string {
  if (['LinkedIn', 'X', 'Reddit', 'YouTube'].includes(name)) return 'Social';
  if (['Google', 'Bing', 'DuckDuckGo'].includes(name)) return 'Search';
  if (name === 'GitHub') return 'Referral';
  return name;
}

export function normalizePageKey(rawPath: string | null | undefined): string {
  if (!rawPath) return '/';
  const cleaned = rawPath.split('?')[0].split('#')[0].replace(/\/+$/, '');
  return cleaned === '' ? '/' : cleaned;
}

export function isAllowedPublicPath(path: string): boolean {
  if (!path.startsWith('/') || path.includes('..') || path.includes('//')) return false;
  if (path.startsWith('/studio') || path.startsWith('/preview') || path.startsWith('/api')) return false;
  return (
    path === '/' ||
    path === '/about' ||
    path === '/projects' ||
    path === '/journal' ||
    path === '/articles' ||
    path === '/blog' ||
    path === '/changelog' ||
    path === '/roadmap' ||
    path === '/privacy' ||
    /^\/(projects|journal|articles|posts)\/[a-z0-9-]+$/i.test(path)
  );
}

export function toSafeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replaceAll('"', '""')}"`;
}
