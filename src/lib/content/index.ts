import gitCommitsData from '../../../data/activity/git-commits.json';
import { getNotionPublishedEntries } from './published-provider';
import { PORTFOLIO_PERSONAL_PROJECTS } from './portfolio-projects';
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
  Project,
  RoadmapItem,
  TechnicalArticle,
} from './types';

function toDateKey(isoOrDate: string): string {
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function loadGitCommitCounts(): Record<string, number> {
  const data = gitCommitsData as { byDate?: Record<string, number> };
  return data && typeof data.byDate === 'object' && data.byDate ? data.byDate : {};
}

export class CompositeContentProvider implements ContentProvider {
  private _journalCache: JournalEntry[] | null = null;
  private _projectsCache: Project[] | null = null;

  getProfile() {
    return MOCK_PROFILE;
  }

  getProjects(): Project[] {
    if (this._projectsCache) return this._projectsCache;
    const bySlug = new Map<string, Project>();
    // Seed with existing mock projects so legacy slugs stay valid.
    for (const proj of MOCK_PROJECTS) bySlug.set(proj.slug, proj);
    // Overlay synced personal projects from portfolio (richer case studies, Mermaid, images).
    for (const proj of PORTFOLIO_PERSONAL_PROJECTS) {
      const existing = bySlug.get(proj.slug);
      bySlug.set(proj.slug, existing ? {
        ...existing,
        ...proj,
        roadmap: proj.roadmap.length > 0 ? proj.roadmap : existing.roadmap,
      } : proj);
    }
    this._projectsCache = [...bySlug.values()].sort(
      (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    );
    return this._projectsCache;
  }

  getProjectBySlug(slug: string) {
    return this.getProjects().find((p) => p.slug === slug);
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
    return this.getProjects().flatMap((p) => p.roadmap);
  }

  private buildHeatmapFromCounts(counts: Map<string, number>, days: number): ActivityDay[] {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const result: ActivityDay[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setUTCDate(today.getUTCDate() - i);
      const dateStr = d.toISOString().slice(0, 10);
      const count = counts.get(dateStr) || 0;
      const level: 0 | 1 | 2 | 3 | 4 =
        count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4;
      result.push({ date: dateStr, count, level });
    }
    return result;
  }

  getCommitHeatmap(days = 84): ActivityDay[] {
    const counts = new Map<string, number>();
    const gitByDate = loadGitCommitCounts();
    for (const [dateKey, n] of Object.entries(gitByDate)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey) && Number.isFinite(Number(n)) && Number(n) > 0) {
        counts.set(dateKey, (counts.get(dateKey) || 0) + Number(n));
      }
    }
    return this.buildHeatmapFromCounts(counts, days);
  }

  getPublishingHeatmap(days = 84): ActivityDay[] {
    const counts = new Map<string, number>();
    const addCount = (dateKey: string) => {
      if (!dateKey) return;
      counts.set(dateKey, (counts.get(dateKey) || 0) + 1);
    };
    for (const entry of this.getJournalEntries()) addCount(toDateKey(entry.developedAt));
    for (const article of this.getArticles()) addCount(toDateKey(article.publishedAt));
    for (const rel of this.getChangelog()) addCount(toDateKey(rel.date));
    return this.buildHeatmapFromCounts(counts, days);
  }

  /**
   * Combined development & publishing activity (kept for backwards compatibility).
   */
  getActivityHeatmap(days = 84): ActivityDay[] {
    const counts = new Map<string, number>();
    for (const d of this.getCommitHeatmap(days)) {
      if (d.count > 0) counts.set(d.date, (counts.get(d.date) || 0) + d.count);
    }
    for (const d of this.getPublishingHeatmap(days)) {
      if (d.count > 0) counts.set(d.date, (counts.get(d.date) || 0) + d.count);
    }
    return this.buildHeatmapFromCounts(counts, days);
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
