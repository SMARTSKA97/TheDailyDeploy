export interface MediaAsset {
  id: string;
  url: string;
  localPath?: string | null;
  alt: string;
}

export interface ProjectArchitecture {
  overview: string;
  components: Array<{ name: string; role: string }>;
  dataFlow: string[];
  mermaid?: string;
}

export interface ProjectCaseStudySection {
  heading: string;
  body: string;
}

export interface Project {
  slug: string;
  name: string;
  tagline: string;
  summary: string;
  category?: string;
  status: 'Active' | 'Paused' | 'Archived';
  featured: boolean;
  technologies: string[];
  repoUrl?: string;
  liveUrl?: string;
  image?: string;
  imageAlt?: string;
  highlight?: [string, string, string];
  caseStudy?: ProjectCaseStudySection[];
  updatedAt: string;
  architecture: ProjectArchitecture;
  roadmap: RoadmapItem[];
  isSyntheticMock?: boolean;
}

export interface JournalEntry {
  id: string;
  slug: string;
  title: string;
  summary: string;
  markdown: string;
  html: string;
  developedAt: string;
  readingTimeMinutes: number;
  tags: string[];
  projectSlug?: string;
  media: MediaAsset[];
  source: 'notion-published' | 'portfolio-baseline';
  revision?: number;
}

export interface TechnicalArticle {
  slug: string;
  title: string;
  description: string;
  publishedAt: string;
  updatedAt?: string;
  tags: string[];
  markdown: string;
  html: string;
  readingTimeMinutes: number;
  featured?: boolean;
  isSyntheticMock?: boolean;
}

export interface ChangelogRelease {
  version: string;
  date: string;
  projectSlug: string;
  projectName: string;
  summary: string;
  features: string[];
  fixes: string[];
  isSyntheticMock?: boolean;
}

export interface RoadmapItem {
  id: string;
  title: string;
  description: string;
  projectSlug: string;
  projectName: string;
  status: 'Shipped' | 'In Progress' | 'Planned';
  targetQuarter: string;
  isSyntheticMock?: boolean;
}

export interface ExperienceItem {
  role: string;
  organization: string;
  period: string;
  highlights: string[];
}

export interface DeveloperProfile {
  name: string;
  handle: string;
  role: string;
  location: string;
  headline: string;
  bio: string;
  email: string;
  githubUrl: string;
  linkedinUrl: string;
  resumePath: string;
  skills: Array<{ category: string; items: string[] }>;
  experience: ExperienceItem[];
}

export interface ActivityDay {
  date: string; // YYYY-MM-DD
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface DevStats {
  totalProjects: number;
  activeProjects: number;
  totalJournalEntries: number;
  notionPublishedCount: number;
  totalArticles: number;
  totalReleases: number;
}

export interface ContentProvider {
  getProfile(): DeveloperProfile;
  getProjects(): Project[];
  getProjectBySlug(slug: string): Project | undefined;
  getJournalEntries(): JournalEntry[];
  getJournalEntryBySlug(slug: string): JournalEntry | undefined;
  getArticles(): TechnicalArticle[];
  getArticleBySlug(slug: string): TechnicalArticle | undefined;
  getRelatedArticles(slug: string, limit?: number): TechnicalArticle[];
  getChangelog(): ChangelogRelease[];
  getRoadmap(): RoadmapItem[];
  getActivityHeatmap(days?: number): ActivityDay[];
  getCommitHeatmap(days?: number): ActivityDay[];
  getPublishingHeatmap(days?: number): ActivityDay[];
  getStats(): DevStats;
}
