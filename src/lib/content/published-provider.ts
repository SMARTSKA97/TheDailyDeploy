import { loadPublishedRecords } from '../publishing/manifest.mjs';
import { sanitizeMarkdownToHtml, estimateReadingTimeMinutes } from '../publishing/sanitizer.mjs';
import type { JournalEntry } from './types';

function extractSummary(markdown: string): string {
  const plain = markdown
    .replace(/^#+\s+/gm, '')
    .replace(/[*_`>\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= 180) return plain;
  return `${plain.slice(0, 177).trim()}...`;
}

/**
 * Reads persisted, contract-validated public.schema.json records from data/publications/.
 */
export function getNotionPublishedEntries(): JournalEntry[] {
  const records = loadPublishedRecords();
  return records.map((rec: any) => {
    const mediaMeta = rec._manifest?.mediaMeta || [];
    const media = (rec.media || []).map((m: any, idx: number) => ({
      id: m.id,
      url: mediaMeta[idx]?.localPath || m.url,
      localPath: mediaMeta[idx]?.localPath || null,
      alt: m.alt,
    }));

    return {
      id: rec.id,
      slug: rec.slug,
      title: rec.title,
      summary: extractSummary(rec.markdown),
      markdown: rec.markdown,
      html: sanitizeMarkdownToHtml(rec.markdown),
      developedAt: rec.developedAt,
      readingTimeMinutes: estimateReadingTimeMinutes(rec.markdown),
      tags: ['daily-deploy', 'engineering-journal'],
      media,
      source: 'notion-published',
      revision: rec.revision,
    };
  });
}
