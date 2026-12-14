import type { APIRoute } from 'astro';
import { contentProvider } from '../lib/content';

function escapeXml(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export const GET: APIRoute = ({ site }) => {
  const baseUrl = (site?.toString() || 'https://thedailydeploy.com').replace(/\/+$/, '');
  const staticPaths = [
    '/',
    '/projects/',
    '/journal/',
    '/articles/',
    '/changelog/',
    '/roadmap/',
    '/about/',
    '/blog/',
  ];

  const projectPaths = contentProvider.getProjects().map((p) => `/projects/${p.slug}/`);
  const journalPaths = contentProvider.getJournalEntries().map((j) => `/journal/${j.slug}/`);
  const articlePaths = contentProvider.getArticles().map((a) => `/articles/${a.slug}/`);

  const allPaths = [...staticPaths, ...projectPaths, ...journalPaths, ...articlePaths];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  ${allPaths
    .map(
      (p) => `<url>
    <loc>${escapeXml(`${baseUrl}${p}`)}</loc>
  </url>`,
    )
    .join('\n  ')}
</urlset>`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
    },
  });
};
