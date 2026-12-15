import { sanitizeMarkdownToHtml, estimateReadingTimeMinutes } from '../publishing/sanitizer.mjs';
import type {
  ChangelogRelease,
  DeveloperProfile,
  JournalEntry,
  Project,
  RoadmapItem,
  TechnicalArticle,
} from './types';

/**
 * Clearly labeled synthetic/baseline portfolio data for Daily Deploy.
 * Replaceable via ContentProvider without modifying UI components.
 */
export const MOCK_PROFILE: DeveloperProfile = {
  name: 'Daily Deploy Engineering',
  handle: 'thedailydeploy',
  role: 'Systems & Full-Stack Software Engineer',
  location: 'India (IST / Asia/Kolkata)',
  headline: 'Building resilient developer tooling, automated publishing pipelines, and fast static web architectures.',
  bio: 'I design and ship observable software systems—combining static-first web engineering with deterministic automation, strict schema contracts, and zero-bloat runtime footprints.',
  email: 'hello@thedailydeploy.com',
  githubUrl: 'https://github.com/thedailydeploy',
  linkedinUrl: 'https://www.linkedin.com/in/thedailydeploy',
  resumePath: '/resume.txt',
  skills: [
    { category: 'Languages & Runtimes', items: ['TypeScript', 'JavaScript (ESM)', 'Node.js', 'SQL', 'HTML5', 'CSS3'] },
    { category: 'Web & Edge', items: ['Astro', 'Cloudflare Workers & Static Assets', 'Web Standards', 'Accessibility (WCAG AA)'] },
    { category: 'Architecture & Reliability', items: ['JSON Schema (Ajv)', 'Contract-Driven Pipelines', 'CI/CD (GitHub Actions)', 'Automated Testing'] },
  ],
  experience: [
    {
      role: 'Principal Systems & Web Engineer',
      organization: 'Daily Deploy Lab',
      period: '2024 — Present',
      highlights: [
        'Architected a contract-driven publishing pipeline separating editorial Notion workflows from static Astro delivery.',
        'Enforced zero-trust build gates with Ajv draft-07 schema validation, revision locking, and HTML sanitization.',
      ],
    },
    {
      role: 'Senior Full-Stack Engineer',
      organization: 'Cloud Platform Engineering',
      period: '2021 — 2024',
      highlights: [
        'Led migration of content-heavy web properties to static edge delivery, cutting median TTFB under 50ms.',
        'Designed observable CI/CD release gates with automated post-deployment verification and rollback.',
      ],
    },
  ],
};

export const MOCK_PROJECTS: Project[] = [
  {
    slug: 'daily-deploy-web',
    name: 'Daily Deploy Web',
    tagline: 'Zero-runtime static engineering portfolio & automated journal',
    summary: 'Static Astro 6 site consuming contract-validated publications from Notion with persistent manifests, durable media mirroring, and sub-second page loads.',
    status: 'Active',
    featured: true,
    technologies: ['Astro', 'TypeScript', 'Node.js', 'Ajv', 'Cloudflare'],
    repoUrl: 'https://github.com/thedailydeploy/TheDailyDeploy',
    liveUrl: 'https://thedailydeploy.com',
    updatedAt: '2026-12-13T12:00:00+05:30',
    isSyntheticMock: true,
    architecture: {
      overview: 'Presentation components depend strictly on a ContentProvider interface. Published records are ingested via a build-time CLI pipeline that validates candidate.schema.json, projects allowlisted public.schema.json fields, and persists entries to a local manifest.',
      components: [
        { name: 'Publishing Gate (Ajv)', role: 'Validates schema, revision equality, approval flags, and UTC due timestamps' },
        { name: 'Manifest & Media Sync', role: 'Tracks claimed (id, revision) pairs and mirrors cleared HTTPS media locally' },
        { name: 'Astro Static Renderer', role: 'Generates semantic HTML, RSS, and sitemap with minimal client JavaScript' },
      ],
      dataFlow: [
        'Notion Daily Deploy Publications -> Candidate Mapper -> Ajv + Clock Gate',
        'Pre-claim Recheck -> Status: Deploying -> Allowlist Projection (public.schema.json)',
        'Astro Static Build -> Post-Deploy Verification -> Status: Published',
      ],
    },
    roadmap: [
      {
        id: 'rm-dd-1',
        title: 'Integration Contract v1.0.0 Consumer',
        description: 'Strict schema validation, field allowlisting, and persistent manifest.',
        projectSlug: 'daily-deploy-web',
        projectName: 'Daily Deploy Web',
        status: 'Shipped',
        targetQuarter: 'Q4 2026',
        isSyntheticMock: true,
      },
      {
        id: 'rm-dd-2',
        title: 'Scheduled Automated Publishing',
        description: 'Enable cron-triggered GitHub Actions sync after production credentials are provisioned.',
        projectSlug: 'daily-deploy-web',
        projectName: 'Daily Deploy Web',
        status: 'In Progress',
        targetQuarter: 'Q1 2027',
        isSyntheticMock: true,
      },
    ],
  },
  {
    slug: 'developer-intelligence',
    name: 'Developer Intelligence',
    tagline: 'Editorial workflow & multi-channel publishing orchestration',
    summary: 'Structured Notion-backed engineering story pipeline that transforms development logs into reviewed, revision-locked publication candidates.',
    status: 'Active',
    featured: true,
    technologies: ['TypeScript', 'Notion API', 'JSON Schema', 'Node.js'],
    updatedAt: '2026-12-10T18:00:00+05:30',
    isSyntheticMock: true,
    architecture: {
      overview: 'Separates raw development journal capture from human-reviewed engineering stories and platform-specific calendar scheduling.',
      components: [
        { name: 'Contract Schemas', role: 'Defines candidate.schema.json and public.schema.json v1.0.0' },
        { name: 'Revision Lock', role: 'Clears approval whenever public content, media, or schedule changes' },
      ],
      dataFlow: [
        'Development Journal -> Engineering Stories -> Content Calendar -> Daily Deploy Publications',
      ],
    },
    roadmap: [
      {
        id: 'rm-di-1',
        title: 'Phase 0 Contract & Schemas',
        description: 'Publish machine-readable v1.0.0 contract and test fixtures.',
        projectSlug: 'developer-intelligence',
        projectName: 'Developer Intelligence',
        status: 'Shipped',
        targetQuarter: 'Q4 2026',
        isSyntheticMock: true,
      },
      {
        id: 'rm-di-2',
        title: 'Analytics Feedback Loop',
        description: 'Record post-publication impressions and clicks back to Notion Analytics.',
        projectSlug: 'developer-intelligence',
        projectName: 'Developer Intelligence',
        status: 'Planned',
        targetQuarter: 'Q2 2027',
        isSyntheticMock: true,
      },
    ],
  },
  {
    slug: 'edge-cache-inspector',
    name: 'Edge Cache Inspector',
    tagline: 'CLI diagnostic tool for HTTP cache headers and static asset integrity',
    summary: 'Lightweight Node.js CLI that audits CDN cache-control directives, ETags, and compression across static deployments.',
    status: 'Paused',
    featured: false,
    technologies: ['Node.js', 'HTTP/2', 'CLI'],
    updatedAt: '2026-11-18T14:20:00+05:30',
    isSyntheticMock: true,
    architecture: {
      overview: 'Stateless probe runner that verifies immutable asset headers and detects accidental no-store regressions.',
      components: [
        { name: 'Header Analyzer', role: 'Checks Cache-Control, ETag, and Vary headers' },
        { name: 'Report Formatter', role: 'Outputs machine-readable JSON for CI gates' },
      ],
      dataFlow: ['Target URLs -> Concurrent Probe -> Assertion Summary'],
    },
    roadmap: [],
  },
];

const ARTICLE_1_MD = `## Why Static-First Wins for Engineering Journals

When building a personal engineering journal, every kilobyte of client-side JavaScript is a tax on reading speed and maintainability.

By compiling Markdown and contract-validated JSON at build time with **Astro**, pages ship as pure HTML and CSS with zero framework runtime overhead.

### Key Architectural Principles

1. **Separate ingestion from presentation**: UI components consume a typed \`ContentProvider\` interface, never raw API payloads.
2. **Validate at the boundary**: Enforce JSON Schema draft-07 and cross-field invariants before any record enters the build manifest.
3. **Preserve published history**: Incremental manifests ensure previously deployed articles remain intact across subsequent builds.`;

const ARTICLE_2_MD = `## Designing a Revision-Locked Publishing Gate

Automated publishing fails catastrophically when draft edits leak into production or when stale approvals publish unreviewed changes.

### The Four Mandatory Checks

- **Explicit approval**: \`publicApproval === true\`
- **Revision equality**: \`approvedRevision === revision\`
- **Non-synthetic guarantee**: \`synthetic === false\`
- **UTC schedule gate**: \`dueAt <= now\` using explicit RFC3339 offsets

Together, these checks guarantee that every published entry reflects an explicit human sign-off on that exact revision.`;

export const MOCK_ARTICLES: TechnicalArticle[] = [
  {
    slug: 'static-first-engineering-journals',
    title: 'Why Static-First Wins for Engineering Journals',
    description: 'Eliminating client-side runtime overhead while keeping automated Notion publishing deterministic and safe.',
    publishedAt: '2026-12-08T10:00:00+05:30',
    tags: ['Astro', 'Architecture', 'Performance'],
    markdown: ARTICLE_1_MD,
    html: sanitizeMarkdownToHtml(ARTICLE_1_MD),
    readingTimeMinutes: estimateReadingTimeMinutes(ARTICLE_1_MD),
    featured: true,
    isSyntheticMock: true,
  },
  {
    slug: 'revision-locked-publishing-gates',
    title: 'Designing a Revision-Locked Publishing Gate',
    description: 'How contract schemas, UTC clock checks, and pre-claim rechecks prevent unapproved drafts from reaching production.',
    publishedAt: '2026-12-11T15:30:00+05:30',
    tags: ['Security', 'JSON Schema', 'Automation'],
    markdown: ARTICLE_2_MD,
    html: sanitizeMarkdownToHtml(ARTICLE_2_MD),
    readingTimeMinutes: estimateReadingTimeMinutes(ARTICLE_2_MD),
    featured: true,
    isSyntheticMock: true,
  },
];

const JOURNAL_1_MD = `Completed the initial audit of Daily Deploy and replaced the unstyled tutorial pages with a unified semantic layout, light/dark theme tokens, and pure static Astro output.`;
const JOURNAL_2_MD = `Implemented contract v1.0.0 validation with Ajv draft-07, cross-field \`approvedRevision === revision\` checks, and strict \`public.schema.json\` field allowlisting.`;

export const MOCK_JOURNAL_ENTRIES: JournalEntry[] = [
  {
    id: 'baseline-journal-2',
    slug: 'contract-v1-publishing-gate',
    title: 'Contract v1.0.0 Publishing Gate & Sanitizer',
    summary: 'Implemented Ajv draft-07 validation, UTC due-time checks, and CommonMark HTML escaping.',
    markdown: JOURNAL_2_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_2_MD),
    developedAt: '2026-12-13T16:00:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_2_MD),
    tags: ['contract', 'security', 'publishing'],
    projectSlug: 'daily-deploy-web',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-1',
    slug: 'static-astro-foundation',
    title: 'Static Astro 6 Foundation & Design System',
    summary: 'Established accessible typography, responsive navigation, and Cloudflare Static Assets configuration.',
    markdown: JOURNAL_1_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_1_MD),
    developedAt: '2026-12-12T11:30:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_1_MD),
    tags: ['astro', 'design-system', 'accessibility'],
    projectSlug: 'daily-deploy-web',
    media: [],
    source: 'portfolio-baseline',
  },
];

export const MOCK_CHANGELOG: ChangelogRelease[] = [
  {
    version: '2.0.0',
    date: '2026-12-15',
    projectSlug: 'daily-deploy-web',
    projectName: 'Daily Deploy Web',
    summary: 'Responsive minimalist UI overhaul, Cloudflare Build Output v1 deployment pipeline, and CI hardening.',
    features: [
      'Responsive desktop, tablet, and mobile grid system with wider 1200px container and split hero snapshot',
      'Minimalist card alignment, subtle staggered entrance animations, reading progress bar, and prefers-reduced-motion support',
      'Enhanced ActivityHeatmap with horizontal scroll container and 5-level intensity legend',
      'Automated GitHub Actions CI & Notion publishing workflows using Cloudflare cf deploy --prebuilt',
    ],
    fixes: [
      'Disabled unused Astro KV SESSION binding in astro.config.mjs so Cloudflare deploys cleanly without provisioning conflicts',
      'Added parent-page fallback discovery in publish-sync.mjs when NOTION_PUBLICATIONS_DB_ID references a parent page',
      'Ordered CI/publish build steps before build-output tests and synced package-lock.json for npm ci',
    ],
    isSyntheticMock: true,
  },
  {
    version: '1.0.0',
    date: '2026-12-13',
    projectSlug: 'daily-deploy-web',
    projectName: 'Daily Deploy Web',
    summary: 'Complete portfolio, engineering journal, and Integration Contract v1.0.0 consumer.',
    features: [
      'Modular ContentProvider abstraction separating UI from Notion/manifest storage',
      'Notion consumer with Ajv draft-07 validation, media mirroring, and persistent manifest',
      'Projects, Journal, Articles, Changelog, Roadmap, About, RSS, and Sitemap routes',
      'Light/Dark theme toggle with zero-flash persistence and WCAG AA contrast',
    ],
    fixes: [
      'Resolved missing document shells and duplicate headings in legacy starter pages',
      'Removed unnecessary server-side KV session runtime in favor of pure static generation',
    ],
    isSyntheticMock: true,
  },
];
