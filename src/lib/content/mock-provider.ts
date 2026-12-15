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
  name: 'Subhrajit Karmakar',
  handle: 'SMARTSKA97',
  role: 'Full Stack Developer',
  location: 'Kolkata, India (IST / Asia/Kolkata)',
  headline: 'Full-stack developer with 2+ years building government e-governance systems at NIC and a live SaaS product built solo.',
  bio: 'Strong in Angular, .NET Core, PostgreSQL, Redis, and Docker—building high-throughput enterprise platforms, real-time SignalR workflows, and static-first web architectures.',
  email: 'ska97.work@gmail.com',
  githubUrl: 'https://github.com/SMARTSKA97',
  linkedinUrl: 'https://www.linkedin.com/in/ska97',
  resumePath: '/resume.txt',
  skills: [
    { category: 'Frontend', items: ['Angular', 'TypeScript', 'RxJS', 'HTML5', 'CSS3'] },
    { category: 'Backend', items: ['.NET Core', 'C#', 'REST APIs', 'Entity Framework Core', 'SignalR', 'RabbitMQ'] },
    { category: 'Database & Caching', items: ['PostgreSQL', 'Redis', 'Flyway'] },
    { category: 'Cloud & DevOps', items: ['Docker', 'Render', 'Cloudflare Pages', 'Neon', 'Upstash', 'GitHub Actions'] },
    { category: 'Tools & Testing', items: ['xUnit', 'Cypress', 'Git', 'JIRA', 'Postman', 'Swagger'] },
  ],
  experience: [
    {
      role: 'Full Stack Developer (Contract)',
      organization: 'National Informatics Centre (NIC) — WBiFMS Project (Kolkata)',
      period: 'Oct 2024 — Present',
      highlights: [
        'Develop and maintain the large-scale government e-Billing, e-Voucher, and JIT-Billing platform using Angular, .NET Core, and PostgreSQL (engaged via Akiko Sherman Infotech Ltd, Aeologic Technologies, and MyITMate Pvt. Ltd.).',
        'Improved PDF rendering performance by 78% through query refactoring and optimized jspdf/pdfsharp configuration.',
        'Restructured backend into a 3-layer architecture and modularized frontend components for maintainability.',
        'Integrated e-Sign (CDAC), OTP authentication, and i18n (ngx-translate) across the platform.',
        'Built real-time contract status notifications with SignalR, replacing ~10 repeated API calls per screen with push updates.',
        'Led a team of 4 to redesign User Management and Module Management from scratch, improving response time by ~18% and concurrent-user capacity by ~27%.',
        'Implemented RabbitMQ messaging for asynchronous communication between e-Voucher and external applications.',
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
    repoUrl: 'https://github.com/SMARTSKA97/TheDailyDeploy',
    liveUrl: 'https://thedailydeploy.ska97homelab.uk',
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
        title: 'Contract & Schema Validation',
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
  {
    slug: 'live-financial-planner',
    name: 'Live Financial Planner',
    tagline: 'Full-stack personal finance SaaS with group settlements and credit card tracking',
    summary: 'Built solo with Angular, .NET Core, PostgreSQL, Redis cache-aside (~40% fewer repeated reads), Flyway migrations, Brevo transactional emails, and automated xUnit/Cypress CI/CD.',
    status: 'Active',
    featured: true,
    technologies: ['Angular', '.NET Core', 'PostgreSQL', 'Redis', 'Docker'],
    repoUrl: 'https://github.com/SMARTSKA97',
    updatedAt: '2026-12-06T18:00:00+05:30',
    isSyntheticMock: true,
    architecture: {
      overview: 'Three-layer .NET Core API backed by PostgreSQL (Neon) and Upstash Redis cache-aside, serving a responsive Angular PWA frontend deployed on Cloudflare.',
      components: [
        { name: 'Settlement & Cashback Engine', role: 'Computes Splitwise-style group balances, split payments, and card cashback rules' },
        { name: 'Redis Cache-Aside Layer', role: 'Caches frequent budget and dashboard queries, cutting repeated DB reads by ~40%' },
        { name: 'Flyway & CI/CD Pipeline', role: 'Versioned SQL schema migrations with xUnit, Cypress, and GitHub Actions deployments' },
      ],
      dataFlow: [
        'Angular PWA -> .NET Core REST API -> Redis Cache Check',
        'Cache Miss -> PostgreSQL (Neon) -> Populate Redis TTL -> Response',
        'Budget Alert / Auth -> Brevo Transactional Email API',
      ],
    },
    roadmap: [
      {
        id: 'road-fin-1',
        title: 'Multi-Currency Travel Expense Mode',
        description: 'Support automatic FX conversion and offline receipt queueing in PWA.',
        projectSlug: 'live-financial-planner',
        projectName: 'Live Financial Planner',
        status: 'Planned',
        targetQuarter: 'Q1 2027',
        isSyntheticMock: true,
      },
    ],
  },
  {
    slug: 'homelab-infrastructure',
    name: 'Homelab Infrastructure',
    tagline: 'Self-hosted multi-container infrastructure-as-code monorepo',
    summary: 'Documented and version-controlled home server running Cloudflared, Forgejo, Vaultwarden, Paperless-ngx, StirlingPDF, Uptime Kuma, and Immich via Docker Compose.',
    status: 'Active',
    featured: false,
    technologies: ['Docker', 'Cloudflare', 'Linux', 'YAML'],
    repoUrl: 'https://github.com/SMARTSKA97',
    updatedAt: '2026-10-29T20:15:00+05:30',
    isSyntheticMock: true,
    architecture: {
      overview: 'Declarative Docker Compose stacks organized as a structured monorepo with per-service READMEs, isolated bridge networks, and Cloudflare Zero Trust tunnels.',
      components: [
        { name: 'Cloudflared Ingress', role: 'Exposes internal web services securely without opening router ports' },
        { name: 'Core Productivity Stack', role: 'Runs Forgejo, Vaultwarden, Paperless-ngx, StirlingPDF, and Immich' },
        { name: 'Uptime Kuma Monitor', role: 'Tracks container health, TLS expiry, and service latency' },
      ],
      dataFlow: [
        'Cloudflare Edge -> Cloudflared Tunnel -> Docker Internal Network',
        'Git Push -> Monorepo Compose Definitions -> Recreate Target Stack',
      ],
    },
    roadmap: [
      {
        id: 'road-home-1',
        title: 'Automated Offsite Encrypted Backups',
        description: 'Scheduled Restic snapshots for Paperless, Vaultwarden, and Immich volumes.',
        projectSlug: 'homelab-infrastructure',
        projectName: 'Homelab Infrastructure',
        status: 'In Progress',
        targetQuarter: 'Q1 2027',
        isSyntheticMock: true,
      },
    ],
  },
  {
    slug: 'ultra-yatra-blog',
    name: 'Ultra Yatra Blog',
    tagline: 'Static endurance sports & technical deep-dive blog powered by Astro and Notion',
    summary: 'Fast static blog using Astro and Notion as a headless CMS, deployed on Cloudflare Pages to document endurance training and systems engineering.',
    status: 'Active',
    featured: false,
    technologies: ['Astro', 'Notion API', 'TypeScript', 'Cloudflare'],
    repoUrl: 'https://github.com/SMARTSKA97',
    updatedAt: '2026-11-05T09:00:00+05:30',
    isSyntheticMock: true,
    architecture: {
      overview: 'Build-time Notion content ingestion compiled into zero-JS static HTML and CSS pages.',
      components: [
        { name: 'Notion CMS Loader', role: 'Fetches published posts and training logs at build time' },
        { name: 'Astro Static Output', role: 'Pre-renders clean semantic HTML on Cloudflare edge' },
      ],
      dataFlow: ['Notion Database -> Build-Time Fetch -> Static Cloudflare Pages'],
    },
    roadmap: [],
  },
  {
    slug: 'zenigma',
    name: 'Zenigma',
    tagline: 'Multi-game puzzle & brain-training platform (Sudoku World, Comet Slice, Word Dailies, Mental Maths)',
    summary: 'Interactive puzzle suite featuring 28 Sudoku variants, 23 mental-maths trick drills, Comet Slice action levels, and offline-resilient Service Worker networking.',
    status: 'Active',
    featured: true,
    technologies: ['TypeScript', 'Service Worker', 'Canvas/SVG', 'Cloudflare'],
    repoUrl: 'https://github.com/SMARTSKA97',
    updatedAt: '2026-12-10T18:00:00+05:30',
    isSyntheticMock: true,
    architecture: {
      overview: 'Client-first puzzle engine with deterministic level-pack test vectors, Service Worker API bypass for live endpoints, and per-track progression.',
      components: [
        { name: 'Sudoku World Engine', role: 'Generates and validates 28 Sudoku variants with booklet rules and test vectors' },
        { name: 'Maths & Comet Slice', role: '23 mental-maths trick drills plus touch-tuned Canvas/SVG Comet Slice gameplay' },
        { name: 'Resilient Edge Sync', role: 'Bypasses SW cache for API calls and surfaces CORS-preserved 403/connection diagnostics' },
      ],
      dataFlow: [
        'Level Pack Vectors -> Deterministic Puzzle Validator -> Interactive Board',
        'API Call -> Bypass Service Worker -> Edge Guard (CORS-safe) -> Wake/Progress Sync',
      ],
    },
    roadmap: [
      {
        id: 'road-zen-1',
        title: '28 Sudoku Variants & Booklet Rules',
        description: 'Shipped 28 variants with deterministic level packs and validation vectors.',
        projectSlug: 'zenigma',
        projectName: 'Zenigma',
        status: 'Shipped',
        targetQuarter: 'Q4 2026',
        isSyntheticMock: true,
      },
      {
        id: 'road-zen-2',
        title: '23 Mental-Maths Trick Drills',
        description: 'Added levelled Practice tab covering 6 mental-maths topics.',
        projectSlug: 'zenigma',
        projectName: 'Zenigma',
        status: 'Shipped',
        targetQuarter: 'Q4 2026',
        isSyntheticMock: true,
      },
    ],
  },
  {
    slug: 'healthos',
    name: 'HealthOS',
    tagline: 'Multi-tenant endurance training, recovery analytics, and Intervals.icu sync platform',
    summary: 'Tracks athlete wellness, PMC fitness/fatigue, power/HR zone distributions, and planned workout loads with multi-tenant PostgreSQL isolation.',
    status: 'Active',
    featured: false,
    technologies: ['TypeScript', 'PostgreSQL', 'Intervals.icu API', 'Analytics'],
    repoUrl: 'https://github.com/SMARTSKA97',
    updatedAt: '2026-12-14T19:00:00+05:30',
    isSyntheticMock: true,
    architecture: {
      overview: 'Multi-tenant training analytics backend syncing Intervals.icu activities and wellness into indexed per-user schemas.',
      components: [
        { name: 'Intervals.icu Sync Service', role: 'Synchronizes activities and wellness with 429 backoff and timezone normalization' },
        { name: 'PMC & Readiness Engine', role: 'Computes planned workout load, zone distributions, and nullable event readiness' },
        { name: 'EnergyBalanceEngine', role: 'Unit-tested metabolic and training-load balance calculator' },
      ],
      dataFlow: [
        'Intervals.icu API -> Rate-Limited Sync -> Multi-Tenant DB (user_id indexed)',
        'Activities + Wellness -> PMC / Zone Service -> Training Calendar UI',
      ],
    },
    roadmap: [
      {
        id: 'road-hos-1',
        title: 'Multi-Tenant Schema Isolation',
        description: 'Added user_id columns and composite indices across all database tables.',
        projectSlug: 'healthos',
        projectName: 'HealthOS',
        status: 'Shipped',
        targetQuarter: 'Q4 2026',
        isSyntheticMock: true,
      },
    ],
  },
  {
    slug: 'cubetrainer',
    name: 'CubeTrainer',
    tagline: 'Offline-first 3D Rubik’s Cube trainer with spaced-recall memory loops',
    summary: 'Interactive 3D practice cube with step-by-step move player, F2L/OLL/PLL case diagrams, spaced-recall levels, and zero-wake-up offline architecture.',
    status: 'Active',
    featured: false,
    technologies: ['TypeScript', '3D Cube', 'PWA', 'Offline-First'],
    repoUrl: 'https://github.com/SMARTSKA97',
    updatedAt: '2026-11-05T21:00:00+05:30',
    isSyntheticMock: true,
    architecture: {
      overview: 'Offline-first PWA that runs all lessons, 3D move animations, and spaced-recall scheduling locally without keeping serverless DBs awake.',
      components: [
        { name: '3D Move Player', role: 'Animates scrambles and algorithms with prime-move accuracy and goal checks' },
        { name: 'Spaced-Recall Memory Loop', role: 'Schedules Today next-step drills across beginner, F2L, OLL, and PLL stages' },
        { name: 'Case Diagram Renderer', role: 'Draws F2L, beginner, and OLL+PLL case pictures consistently' },
      ],
      dataFlow: [
        'Local Lesson State -> Spaced-Recall Scheduler -> Today Drill Queue',
        '3D Cube Input -> Goal Checker -> XP & Level Progression',
      ],
    },
    roadmap: [
      {
        id: 'road-cube-1',
        title: 'Hands-On 3D Practice Cube & Spaced Recall',
        description: 'Shipped interactive lessons with goal checks, hints, and spaced-recall memory loop.',
        projectSlug: 'cubetrainer',
        projectName: 'CubeTrainer',
        status: 'Shipped',
        targetQuarter: 'Q4 2026',
        isSyntheticMock: true,
      },
    ],
  },
  {
    slug: 'angular-admin-template',
    name: 'Angular 20 Admin Template',
    tagline: 'Reusable enterprise Angular 20 + Tailwind CSS RBAC & layout starter',
    summary: 'Modular Angular 20 application template featuring User, Role, Permission, and Module Management CRUD, state stores, and SweetAlert2 notifications.',
    status: 'Active',
    featured: false,
    technologies: ['Angular 20', 'TypeScript', 'Tailwind CSS', 'RxJS'],
    repoUrl: 'https://github.com/SMARTSKA97',
    updatedAt: '2026-07-10T17:00:00+05:30',
    isSyntheticMock: true,
    architecture: {
      overview: 'Feature-modular Angular 20 architecture with shared data-table components, reactive state stores, and responsive sidebar/topbar shell.',
      components: [
        { name: 'RBAC Modules', role: 'User, Role, Permission, Service, and Module Management workflows' },
        { name: 'Reusable Data Table & Alerts', role: 'Shared table component and SweetAlert2 toast/confirmation service' },
      ],
      dataFlow: ['Feature Module -> State Store -> Shared Data Table / Alert Service'],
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

const ARTICLE_3_MD = `## Cutting Database Reads by 40% with Redis Cache-Aside in .NET Core

When a personal finance dashboard loads monthly budgets, category totals, and recent settlements on every navigation, repeated PostgreSQL aggregations quickly become the main latency bottleneck.

### The Cache-Aside Pattern

1. **Check Redis first** using a scoped key (\`budget:{userId}:{month}\`).
2. **On cache miss**, query PostgreSQL, serialize the DTO, and write it to Redis with a bounded TTL.
3. **On mutation** (new expense, settlement, or category edit), explicitly invalidate the affected user/month keys.

\`\`\`csharp
var cached = await _cache.GetStringAsync(cacheKey);
if (cached is not null)
    return JsonSerializer.Deserialize<BudgetSummaryDto>(cached)!;

var summary = await _repository.GetMonthlySummaryAsync(userId, month);
await _cache.SetStringAsync(cacheKey, JsonSerializer.Serialize(summary), CacheOptions);
return summary;
\`\`\`

> Keep cache keys versioned when DTO shapes evolve so rolling deploys never deserialize stale payloads.`;

const ARTICLE_4_MD = `## Replacing 10 Polling Calls per Screen with SignalR Push Updates

In large e-governance workflows, users frequently wait on multi-step contract approvals, e-Sign callbacks, and asynchronous voucher checks.

Polling multiple endpoints every few seconds wastes database connections and clutters browser network tabs. By introducing a scoped **SignalR** hub:

- Clients subscribe to their active contract or batch group on view mount.
- Backend workers push status transitions (\`Signed\`, \`Verified\`, \`Dispatched\`) the instant they commit.
- Angular RxJS streams update the UI state without manual page refreshes.

Result: **~10 repeated API calls per screen eliminated**, cleaner server load profiles, and immediate feedback for operators.`;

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
  {
    slug: 'redis-cache-aside-dotnet',
    title: 'Cutting Database Reads by 40% with Redis Cache-Aside',
    description: 'Practical cache-key scoping, explicit invalidation, and DTO versioning in .NET Core + PostgreSQL.',
    publishedAt: '2026-12-03T14:00:00+05:30',
    tags: ['.NET Core', 'Redis', 'Performance'],
    markdown: ARTICLE_3_MD,
    html: sanitizeMarkdownToHtml(ARTICLE_3_MD),
    readingTimeMinutes: estimateReadingTimeMinutes(ARTICLE_3_MD),
    featured: true,
    isSyntheticMock: true,
  },
  {
    slug: 'signalr-realtime-egovernance',
    title: 'Replacing 10 Polling Calls per Screen with SignalR',
    description: 'Event-driven contract status notifications across Angular and .NET Core without polling overhead.',
    publishedAt: '2026-11-22T11:15:00+05:30',
    tags: ['SignalR', 'Angular', 'Architecture'],
    markdown: ARTICLE_4_MD,
    html: sanitizeMarkdownToHtml(ARTICLE_4_MD),
    readingTimeMinutes: estimateReadingTimeMinutes(ARTICLE_4_MD),
    featured: false,
    isSyntheticMock: true,
  },
];

const JOURNAL_1_MD = `Completed the initial audit of Daily Deploy and replaced the unstyled tutorial pages with a unified semantic layout, light/dark theme tokens, and pure static Astro output.`;
const JOURNAL_2_MD = `Implemented contract v1.0.0 validation with Ajv draft-07, cross-field \`approvedRevision === revision\` checks, and strict \`public.schema.json\` field allowlisting.`;
const JOURNAL_3_MD = `Upgraded the public UI to utilize full widescreen desktop space (\`1400px\` max width), added a 52-week contribution heatmap, balanced the Projects view into 3 columns, and shipped \`Ctrl+K\` quick navigation.`;
const JOURNAL_4_MD = `Hardened the publishing pipeline with staged media promotion, standalone Ajv contract validators for Cloudflare Workers, and live deployment verification receipts.`;
const JOURNAL_5_MD = `Integrated Redis cache-aside in Live Financial Planner alongside Flyway versioned migrations, cutting repeated monthly summary database reads by ~40%.`;
const JOURNAL_6_MD = `Refactored heavy e-Billing PDF export queries and tuned jspdf/pdfsharp generation settings, improving PDF rendering speed by 78% in production workflows.`;
const JOURNAL_7_MD = `Replaced ~10 repeated polling API calls per screen with a SignalR notification hub pushing real-time contract status updates to Angular clients.`;
const JOURNAL_8_MD = `Consolidated Docker Compose stacks for Cloudflared, Forgejo, Vaultwarden, Paperless, StirlingPDF, and Immich into a structured homelab monorepo.`;

const JOURNAL_9_MD = `Added **user_id** columns and composite indices across all HealthOS database schemas, enabling clean multi-tenant data isolation for athlete profiles, wellness logs, and training activities.`;
const JOURNAL_10_MD = `Shipped **28 new Sudoku variants** in Zenigma Sudoku World along with booklet rules, curated level packs, and deterministic test vectors.`;
const JOURNAL_11_MD = `Added a third **Maths Practice** tab in Zenigma featuring 6 topics and **23 mental-maths tricks** with guided lessons and levelled drills.`;
const JOURNAL_12_MD = `Fixed Zenigma's Service Worker so live API calls bypass cache, stopped retry loops on server refusal, and preserved CORS headers on edge-blocked responses so devices can diagnose \`403\` errors cleanly.`;
const JOURNAL_13_MD = `Restyled **Comet Slice** in Zenigma with a dusk-purple palette, planet ground, blade swipe effects, skull blast animations, and easier touch targets on iOS; also fixed Word Dailies state reuse across consecutive games.`;
const JOURNAL_14_MD = `Shipped **Hands-on 3D Cube Lessons** and a **Spaced-Recall Memory Loop** in CubeTrainer—complete with on-screen practice cube goal checks, hints, Today next-step scheduling, and responsive layouts down to 280px screens.`;
const JOURNAL_15_MD = `Made CubeTrainer truly offline-first by removing the 60-second background sync poll and readiness probe so sleeping backend APIs and Neon databases aren't kept awake unnecessarily.`;
const JOURNAL_16_MD = `Implemented the **Intervals.icu Sync Service** in HealthOS with date-range activity filtering, PMC/recovery metrics in the training calendar, nullable readiness evaluation, and HTTP 429 + timezone fixes.`;
const JOURNAL_17_MD = `Built the **F2L, Beginner, and OLL+PLL case diagram renderer** and step-by-step 3D move player in CubeTrainer with prime-move animation fixes.`;
const JOURNAL_18_MD = `Added **EnergyBalanceEngine** unit tests in HealthOS and wrapped up the initial **Chronora** release.`;
const JOURNAL_19_MD = `Completed RBAC **Role, Permission, Service, and Module Management** UI with nav tabs in the Angular 20 Reusable Template.`;
const JOURNAL_20_MD = `Implemented **User Management CRUD**, state store, reusable data table, SweetAlert2 toast/confirmation alert service, and responsive Tailwind CSS shell in the Angular 20 Template.`;
const JOURNAL_21_MD = `Initialized Daily Deploy with Astro, Cloudflare adapter, home/about/blog routes, and initial Wrangler configuration.`;

export const MOCK_JOURNAL_ENTRIES: JournalEntry[] = [
  {
    id: 'baseline-journal-8',
    slug: 'full-width-ui-and-command-palette',
    title: 'Full-Width Responsive UI & Command Palette Search',
    summary: 'Expanded layout width, 52-week activity heatmap, 3-column Projects grid, and Ctrl+K quick jump modal.',
    markdown: JOURNAL_3_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_3_MD),
    developedAt: '2026-12-15T17:50:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_3_MD),
    tags: ['ui', 'astro', 'accessibility'],
    projectSlug: 'daily-deploy-web',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-7',
    slug: 'staged-media-and-deploy-receipts',
    title: 'Staged Media Promotion & Live Deploy Receipts',
    summary: 'Secured dev bridges, enforced standalone schema parity, and verified live URLs before Notion confirmation.',
    markdown: JOURNAL_4_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_4_MD),
    developedAt: '2026-12-14T18:10:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_4_MD),
    tags: ['security', 'cloudflare', 'publishing'],
    projectSlug: 'daily-deploy-web',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-9',
    slug: 'healthos-multi-tenant-user-id-migrations',
    title: 'HealthOS: Multi-Tenant Database Isolation',
    summary: 'Added user_id columns and indices across all database schemas for multi-tenant athlete support.',
    markdown: JOURNAL_9_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_9_MD),
    developedAt: '2026-12-14T11:20:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_9_MD),
    tags: ['postgresql', 'multi-tenant', 'healthos'],
    projectSlug: 'healthos',
    media: [],
    source: 'portfolio-baseline',
  },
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
    title: 'Static Astro Foundation & Design System',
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
  {
    id: 'baseline-journal-10',
    slug: 'zenigma-28-sudoku-variants',
    title: 'Zenigma: 28 Sudoku Variants & Test Vectors',
    summary: 'Expanded Sudoku World with 28 rule variants, booklet guides, level packs, and validation test vectors.',
    markdown: JOURNAL_10_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_10_MD),
    developedAt: '2026-12-10T19:00:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_10_MD),
    tags: ['zenigma', 'puzzles', 'typescript'],
    projectSlug: 'zenigma',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-6',
    slug: 'redis-cache-aside-financial-planner',
    title: 'Redis Cache-Aside & Flyway Schema Migrations',
    summary: 'Reduced repeated PostgreSQL dashboard reads by ~40% with scoped Redis caching and Flyway migrations.',
    markdown: JOURNAL_5_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_5_MD),
    developedAt: '2026-12-06T19:00:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_5_MD),
    tags: ['redis', 'postgresql', 'dotnet'],
    projectSlug: 'live-financial-planner',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-5',
    slug: 'pdf-rendering-78-percent-faster',
    title: 'PDF Rendering Optimization: 78% Faster Exports',
    summary: 'Refactored e-Billing export queries and tuned jspdf/pdfsharp pipelines for high-volume documents.',
    markdown: JOURNAL_6_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_6_MD),
    developedAt: '2026-11-28T15:45:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_6_MD),
    tags: ['performance', 'dotnet', 'angular'],
    projectSlug: 'daily-deploy-web',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-4',
    slug: 'signalr-push-notifications',
    title: 'Real-Time Contract Status Notifications with SignalR',
    summary: 'Eliminated ~10 repeated polling calls per screen using push updates across .NET Core and Angular.',
    markdown: JOURNAL_7_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_7_MD),
    developedAt: '2026-11-15T14:20:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_7_MD),
    tags: ['signalr', 'angular', 'realtime'],
    projectSlug: 'daily-deploy-web',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-11',
    slug: 'zenigma-mental-maths-practice',
    title: 'Zenigma: 23 Mental-Maths Tricks & Levelled Drills',
    summary: 'Shipped a dedicated Practice tab with 6 topics, guided lessons, and levelled mental-maths drills.',
    markdown: JOURNAL_11_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_11_MD),
    developedAt: '2026-11-15T11:00:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_11_MD),
    tags: ['zenigma', 'maths', 'education'],
    projectSlug: 'zenigma',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-12',
    slug: 'zenigma-service-worker-api-bypass',
    title: 'Zenigma: Service Worker API Bypass & Edge Diagnostics',
    summary: 'Bypassed SW caching on API calls, stopped wake-up loops, and preserved CORS headers on 403 responses.',
    markdown: JOURNAL_12_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_12_MD),
    developedAt: '2026-11-12T18:30:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_12_MD),
    tags: ['service-worker', 'cloudflare', 'cors'],
    projectSlug: 'zenigma',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-13',
    slug: 'zenigma-comet-slice-dusk-restyle',
    title: 'Zenigma: Comet Slice Restyle & Word Dailies Fix',
    summary: 'Redesigned Comet Slice with dusk-purple visuals, iOS touch tuning, and fixed Word Dailies page reuse.',
    markdown: JOURNAL_13_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_13_MD),
    developedAt: '2026-11-07T17:15:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_13_MD),
    tags: ['zenigma', 'ui', 'mobile'],
    projectSlug: 'zenigma',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-14',
    slug: 'cubetrainer-3d-practice-spaced-recall',
    title: 'CubeTrainer: 3D Practice Cube & Spaced-Recall Loop',
    summary: 'Added hands-on 3D cube lessons with goal checks, spaced-recall levels, and 280px responsive support.',
    markdown: JOURNAL_14_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_14_MD),
    developedAt: '2026-11-05T20:45:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_14_MD),
    tags: ['cubetrainer', '3d', 'pwa'],
    projectSlug: 'cubetrainer',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-16',
    slug: 'healthos-intervals-icu-sync-and-pmc',
    title: 'HealthOS: Intervals.icu Sync, PMC & 429/Timezone Fixes',
    summary: 'Integrated Intervals.icu activity/wellness sync, planned load calculations, and rate-limit/timezone fixes.',
    markdown: JOURNAL_16_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_16_MD),
    developedAt: '2026-11-03T16:30:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_16_MD),
    tags: ['healthos', 'intervals-icu', 'analytics'],
    projectSlug: 'healthos',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-3',
    slug: 'homelab-monorepo-cloudflared',
    title: 'Homelab Monorepo Migration & Cloudflared Ingress',
    summary: 'Standardized Docker Compose stacks with per-service READMEs and zero-port Cloudflare tunnels.',
    markdown: JOURNAL_8_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_8_MD),
    developedAt: '2026-10-29T21:00:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_8_MD),
    tags: ['docker', 'homelab', 'cloudflare'],
    projectSlug: 'homelab-infrastructure',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-17',
    slug: 'cubetrainer-f2l-oll-pll-diagrams',
    title: 'CubeTrainer: F2L, OLL & PLL Case Diagrams',
    summary: 'Rendered consistent yellow-top/white-bottom case pictures and Today deep-link solve workflows.',
    markdown: JOURNAL_17_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_17_MD),
    developedAt: '2026-10-14T19:00:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_17_MD),
    tags: ['cubetrainer', 'svg', 'algorithms'],
    projectSlug: 'cubetrainer',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-15',
    slug: 'cubetrainer-offline-first-sleep-fix',
    title: 'CubeTrainer: Offline-First API Sleep Optimization',
    summary: 'Removed 60s sync poll and readiness probe so sleeping backend APIs and Neon DB stay asleep.',
    markdown: JOURNAL_15_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_15_MD),
    developedAt: '2026-10-07T18:00:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_15_MD),
    tags: ['cubetrainer', 'offline-first', 'performance'],
    projectSlug: 'cubetrainer',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-18',
    slug: 'healthos-energy-balance-unit-tests',
    title: 'HealthOS: EnergyBalanceEngine Unit Tests',
    summary: 'Added deterministic unit tests for metabolic and training-load energy balance calculations.',
    markdown: JOURNAL_18_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_18_MD),
    developedAt: '2026-09-12T15:00:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_18_MD),
    tags: ['healthos', 'testing', 'analytics'],
    projectSlug: 'healthos',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-19',
    slug: 'angular20-rbac-module-management',
    title: 'Angular 20 Template: Role, Permission & Module Management',
    summary: 'Implemented role creation, permission mapping, and tabbed module/service management views.',
    markdown: JOURNAL_19_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_19_MD),
    developedAt: '2026-07-10T17:30:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_19_MD),
    tags: ['angular', 'rbac', 'ui'],
    projectSlug: 'angular-admin-template',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-20',
    slug: 'angular20-user-crud-tailwind-shell',
    title: 'Angular 20 Template: User CRUD, State Store & Tailwind Shell',
    summary: 'Built responsive sidebar/topbar shell, reusable data table, and SweetAlert2 alert service.',
    markdown: JOURNAL_20_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_20_MD),
    developedAt: '2026-06-18T18:00:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_20_MD),
    tags: ['angular', 'tailwindcss', 'architecture'],
    projectSlug: 'angular-admin-template',
    media: [],
    source: 'portfolio-baseline',
  },
  {
    id: 'baseline-journal-21',
    slug: 'daily-deploy-initial-astro-setup',
    title: 'Daily Deploy: Initial Astro & Cloudflare Setup',
    summary: 'Initialized the Astro repository, Wrangler config, and baseline portfolio routes.',
    markdown: JOURNAL_21_MD,
    html: sanitizeMarkdownToHtml(JOURNAL_21_MD),
    developedAt: '2026-06-15T12:00:00+05:30',
    readingTimeMinutes: estimateReadingTimeMinutes(JOURNAL_21_MD),
    tags: ['astro', 'cloudflare', 'setup'],
    projectSlug: 'daily-deploy-web',
    media: [],
    source: 'portfolio-baseline',
  },
];

export const MOCK_CHANGELOG: ChangelogRelease[] = [
  {
    version: '2.6.0',
    date: '2026-12-15',
    projectSlug: 'daily-deploy-web',
    projectName: 'Daily Deploy Web',
    summary: 'Higher-quality engineering stories, richer visual diagrams, and more consistent weekly updates.',
    features: [
      'Improved article polish and clarity so engineering stories read smoothly from problem to outcome',
      'Added support for richer visual diagrams, screenshots, and walkthrough animations alongside technical posts',
      'Streamlined the weekly publishing workflow to deliver fresh project updates more consistently',
    ],
    fixes: [
      'Strengthened content checks so only finished, verified articles and images appear on the public site',
    ],
    isSyntheticMock: true,
  },
  {
    version: '2.5.0',
    date: '2026-12-15',
    projectSlug: 'daily-deploy-web',
    projectName: 'Daily Deploy Web',
    summary: 'Streamlined Weekly Review, private visual previews and downloads, project-wise backlog filtering, and weekly automation reports.',
    features: [
      'Redesigned Weekly Review to show finished LinkedIn, X, Facebook, DEV Community, and Daily Deploy posts front and center with instant platform tabs and inline editing',
      'Added private preview and one-click download for visual assets attached in Notion without exposing private drafts publicly',
      'Upgraded Content Backlog with project-by-project summaries, recent vs. historical filters, and a quick view of unused story candidates',
      'Added Weekly Automation Reports showing live story inventory and publishing reserve coverage across all 13 projects',
    ],
    fixes: [
      'Kept internal story-selection scores clearly separated from human approval and editorial readiness',
      'Improved reliability when previewing and downloading time-limited Notion image attachments',
    ],
    isSyntheticMock: true,
  },
  {
    version: '2.4.0',
    date: '2026-12-15',
    projectSlug: 'daily-deploy-web',
    projectName: 'Daily Deploy Web',
    summary: 'Expanded project showcase, multi-month engineering journal history, Studio project toggles, and deployment recovery.',
    features: [
      'Added Zenigma, HealthOS, CubeTrainer, Live Financial Planner, Homelab Infrastructure, Ultra Yatra Blog, and Angular 20 Admin Template to Projects',
      'Populated 21 engineering journal entries and 4 deep-dive technical articles across June–December 2026, lighting up the 52-week Activity Heatmap',
      'Added public visibility toggles in Studio Projects and a project-scoped Stories inbox with variant counts',
      'Added a run ledger and deployment reconciler to recover or flag interrupted releases cleanly',
    ],
    fixes: [
      'Kept scheduled unattended publishing disabled until explicitly authorized while ensuring manual/dry-run flows stay safe',
    ],
    isSyntheticMock: true,
  },
  {
    version: '2.3.0',
    date: '2026-12-15',
    projectSlug: 'daily-deploy-web',
    projectName: 'Daily Deploy Web',
    summary: 'Full-width responsive layout, 52-week activity graph, quick search palette, and week-scoped Studio reviews.',
    features: [
      'Added a Command Palette (Search / Ctrl+K) in the header to jump straight to any project, journal entry, article, or page',
      'Expanded the Activity Heatmap to a full-width 52-week contribution view across Home and Journal',
      'Upgraded desktop layout width and balanced Projects into a 3-column grid with zero empty gaps',
      'Scoped Studio Weekly Review and weekly export packages to the selected week in India Standard Time (IST)',
    ],
    fixes: [
      'Unified article rendering between the public Journal and Studio Article Preview',
      'Added automatic slug deduplication and capped the RSS feed to the latest 50 posts',
      'Improved Studio loading reliability with request deduplication and cached fallback on transient errors',
    ],
    isSyntheticMock: true,
  },
  {
    version: '2.2.0',
    date: '2026-12-15',
    projectSlug: 'daily-deploy-web',
    projectName: 'Daily Deploy Web',
    summary: 'Consistent validation across environments, durable Studio media storage, and cleaner responsive Studio previews.',
    features: [
      'Studio article previews now fill desktop space cleanly and switch smoothly between Desktop, Tablet, and Mobile widths',
      'Added durable cloud storage support for private Studio media uploads with automatic fallback for local editing',
      'Unified validation rules so draft checks and live publishing checks behave identically everywhere',
    ],
    fixes: [
      'Removed internal milestone labels from Studio headers and settings for a cleaner workspace',
      'Strengthened admin login checks, edit conflict protection, and file upload size validation',
      'Aligned Node.js runtime requirements and automated build checks across CI workflows',
    ],
    isSyntheticMock: true,
  },
  {
    version: '2.1.0',
    date: '2026-12-15',
    projectSlug: 'daily-deploy-web',
    projectName: 'Daily Deploy Web',
    summary: 'Safer publishing checks, cleaner Studio navigation, and responsive article previews.',
    features: [
      'Live deployment checks now confirm each newly published article is actually reachable before marking it Published',
      'Article previews in Studio now adapt smoothly across Desktop, Tablet, and Mobile viewports',
      'Media uploads and attachments are staged privately and checked for valid image formats before going live',
      'Removed internal milestone labels from Studio headers and settings for a cleaner workspace',
    ],
    fixes: [
      'Prevented draft or unapproved media from appearing on the public site if a publish step is interrupted',
      'Protected local editorial tools against unauthorized requests and malformed session cookies',
      'Improved Studio layout centering and top-bar responsiveness on smaller screens',
    ],
    isSyntheticMock: true,
  },
  {
    version: '2.0.0',
    date: '2026-12-15',
    projectSlug: 'daily-deploy-web',
    projectName: 'Daily Deploy Web',
    summary: 'Modern responsive redesign, updated About & Resume page, and automated Cloudflare deployment.',
    features: [
      'Refreshed layout across desktop, tablet, and mobile with wider reading space and balanced home snapshot',
      'Added subtle card animations, a top reading progress bar, and reduced-motion accessibility support',
      'Polished Projects, Journal, Articles, Changelog, Roadmap, and 404 pages with clearer headers and breadcrumbs',
      'Updated the About page, technical skills, education, and downloadable resume',
      'Added a scrollable activity heatmap with a clear 5-level intensity legend',
    ],
    fixes: [
      'Kept Daily Deploy branding front and center on the homepage while linking personal bio details to About',
      'Streamlined automated site builds and deployments to Cloudflare without session storage conflicts',
    ],
    isSyntheticMock: true,
  },
  {
    version: '1.0.0',
    date: '2026-12-13',
    projectSlug: 'daily-deploy-web',
    projectName: 'Daily Deploy Web',
    summary: 'Initial launch of Daily Deploy portfolio, engineering journal, and automated Notion publishing.',
    features: [
      'Projects, Engineering Journal, Articles, Changelog, Roadmap, About, RSS feed, and Sitemap',
      'Automated publishing workflow from Notion with strict approval and schedule checks',
      'Light and Dark theme switcher with saved preference and accessible contrast',
    ],
    fixes: [
      'Standardized page layouts, headings, and fast static page delivery',
    ],
    isSyntheticMock: true,
  },
];
