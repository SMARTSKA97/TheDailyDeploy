import crypto from 'node:crypto';
import type { APIRoute } from 'astro';
import { getNotionPublishedEntries } from '../lib/content/published-provider';

export const prerender = true;

/**
 * Safe, public, machine-readable deployment verification manifest.
 * Exposes ONLY non-sensitive metadata for already-published entries so automated
 * deployment verification can confirm exact revision and content hash parity.
 */
export const GET: APIRoute = async () => {
  const entries = getNotionPublishedEntries();
  const safeEntries = entries.map((entry) => {
    const markdown = String(entry.markdown || '');
    const contentHash = crypto.createHash('sha256').update(markdown, 'utf8').digest('hex');
    return {
      id: entry.id,
      slug: entry.slug,
      route: `/journal/${entry.slug}/`,
      revision: entry.revision ?? 1,
      contentHash,
      mediaCount: Array.isArray(entry.media) ? entry.media.length : 0,
      developedAt: entry.developedAt ?? null,
    };
  });

  return new Response(
    JSON.stringify({
      version: '1.0.0',
      generatedAt: new Date().toISOString(),
      entries: safeEntries,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
      },
    }
  );
};
