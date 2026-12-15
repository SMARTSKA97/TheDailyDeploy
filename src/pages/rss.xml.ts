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
  const journal = contentProvider.getJournalEntries();
  const articles = contentProvider.getArticles();

  const items = [
    ...journal.map((j) => ({
      title: j.title,
      link: `${baseUrl}/journal/${j.slug}/`,
      description: j.summary,
      pubDate: new Date(j.publishedAt || j.developedAt).toUTCString(),
      guid: `${baseUrl}/journal/${j.slug}/`,
    })),
    ...articles.map((a) => ({
      title: a.title,
      link: `${baseUrl}/articles/${a.slug}/`,
      description: a.description,
      pubDate: new Date(a.publishedAt).toUTCString(),
      guid: `${baseUrl}/articles/${a.slug}/`,
    })),
  ]
    .sort((a, b) => Date.parse(b.pubDate) - Date.parse(a.pubDate))
    .slice(0, 50);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Daily Deploy — Engineering Journal &amp; Articles</title>
    <link>${escapeXml(baseUrl)}/</link>
    <description>Developer portfolio, engineering journal, and automated technical publishing.</description>
    <language>en-us</language>
    <atom:link href="${escapeXml(baseUrl)}/rss.xml" rel="self" type="application/rss+xml" />
    ${items
      .map(
        (item) => `<item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.link)}</link>
      <guid isPermaLink="true">${escapeXml(item.guid)}</guid>
      <pubDate>${escapeXml(item.pubDate)}</pubDate>
      <description>${escapeXml(item.description)}</description>
    </item>`,
      )
      .join('\n    ')}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
    },
  });
};
