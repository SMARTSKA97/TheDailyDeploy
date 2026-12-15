import { getNotionPublishedEntries } from './published-provider';
import {
  MOCK_ARTICLES,
  MOCK_CHANGELOG,
  MOCK_JOURNAL_ENTRIES,
  MOCK_PROFILE,
  MOCK_PROJECTS,
} from './mock-provider';
import type {
  ActivityDay,
  ContentProvider,
  DevStats,
  JournalEntry,
  RoadmapItem,
  TechnicalArticle,
} from './types';

function toDateKey(isoOrDate: string): string {
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export class CompositeContentProvider implements ContentProvider {
  private _journalCache: JournalEntry[] | null = null;

  getProfile() {
    return MOCK_PROFILE;
  }

  getProjects() {
    return [...MOCK_PROJECTS].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  getProjectBySlug(slug: string) {
    return MOCK_PROJECTS.find((p) => p.slug === slug);
  }

  getJournalEntries(): JournalEntry[] {
    if (this._journalCache) return this._journalCache;
    const notionEntries = getNotionPublishedEntries();
    const seenSlugs = new Set<string>();
    const deduped: JournalEntry[] = [];
    for (const entry of [...notionEntries, ...MOCK_JOURNAL_ENTRIES]) {
      const slugKey = entry.slug.toLowerCase();
      if (seenSlugs.has(slugKey)) continue;
      seenSlugs.add(slugKey);
      deduped.push(entry);
    }
    this._journalCache = deduped.sort((a, b) => Date.parse(b.developedAt) - Date.parse(a.developedAt));
    return this._journalCache;
  }

  getJournalEntryBySlug(slug: string) {
    return this.getJournalEntries().find((e) => e.slug === slug);
  }

  getArticles(): TechnicalArticle[] {
    return [...MOCK_ARTICLES].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  }

  getArticleBySlug(slug: string) {
    return MOCK_ARTICLES.find((a) => a.slug === slug);
  }

  getRelatedArticles(slug: string, limit = 2): TechnicalArticle[] {
    const target = this.getArticleBySlug(slug);
    if (!target) return [];
    const targetTags = new Set(target.tags.map((t) => t.toLowerCase()));
    return this.getArticles()
      .filter((a) => a.slug !== slug)
      .map((a) => ({
        article: a,
        overlap: a.tags.filter((t) => targetTags.has(t.toLowerCase())).length,
      }))
      .sort((a, b) => b.overlap - a.overlap)
      .slice(0, limit)
      .map((item) => item.article);
  }

  getChangelog() {
    return [...MOCK_CHANGELOG].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  }

  getRoadmap(): RoadmapItem[] {
    return MOCK_PROJECTS.flatMap((p) => p.roadmap);
  }

  /**
   * Computes development activity deterministically from actual journal entries, articles, and releases.
   * Never fabricates activity counts.
   */
  getActivityHeatmap(days = 84): ActivityDay[] {
    const counts = new Map<string, number>();

    for (const entry of this.getJournalEntries()) {
      const k = toDateKey(entry.developedAt);
      if (k) counts.set(k, (counts.get(k) || 0) + 1);
    }
    for (const article of this.getArticles()) {
      const k = toDateKey(article.publishedAt);
      if (k) counts.set(k, (counts.get(k) || 0) + 1);
    }
    for (const rel of this.getChangelog()) {
      const k = toDateKey(rel.date);
      if (k) counts.set(k, (counts.get(k) || 0) + 1);
    }

    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const result: ActivityDay[] = [];

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setUTCDate(today.getUTCDate() - i);
      const dateStr = d.toISOString().slice(0, 10);
      const count = counts.get(dateStr) || 0;
      const level: 0 | 1 | 2 | 3 | 4 =
        count === 0 ? 0 : count === 1 ? 1 : count === 2 ? 2 : count <= 4 ? 3 : 4;
      result.push({ date: dateStr, count, level });
    }

    return result;
  }

  getStats(): DevStats {
    const projects = this.getProjects();
    const journal = this.getJournalEntries();
    return {
      totalProjects: projects.length,
      activeProjects: projects.filter((p) => p.status === 'Active').length,
      totalJournalEntries: journal.length,
      notionPublishedCount: journal.filter((j) => j.source === 'notion-published').length,
      totalArticles: this.getArticles().length,
      totalReleases: this.getChangelog().length,
    };
  }
}

if (import.meta.env.PROD && process.env.DAILY_DEPLOY_PREVIEW === 'true') {
  throw new Error('FATAL: DAILY_DEPLOY_PREVIEW=true is forbidden during production builds.');
}

export function isPreviewModeEnabled(): boolean {
  return !import.meta.env.PROD && process.env.DAILY_DEPLOY_PREVIEW === 'true';
}

export const contentProvider: ContentProvider = new CompositeContentProvider();
