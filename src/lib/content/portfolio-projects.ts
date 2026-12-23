import type { Project } from './types';

/**
 * Personal projects synced from the sibling portfolio repository (portfolio/src/content/projects/*.md).
 * Enriched with architecture flows, Mermaid diagrams, and roadmap milestones for Daily Deploy.
 */
export const PORTFOLIO_PERSONAL_PROJECTS: Project[] = [
  {
    slug: 'live-financial-planner',
    name: 'FinPlanner',
    tagline: 'Track spendable cash, card debt and recurring commitments in one place.',
    summary: 'Personal finance dashboard uniting credit cards, EMIs, shared expenses, budgets, and recurring commitments with Redis caching and Flyway migrations.',
    category: 'Personal finance',
    status: 'Active',
    featured: true,
    technologies: ['Angular', '.NET Core', 'PostgreSQL', 'Redis', 'Flyway', 'Brevo', 'xUnit', 'Cypress'],
    repoUrl: 'https://github.com/FinPlannerApp/api',
    liveUrl: 'https://finplanner.ska97homelab.uk',
    image: '/projects/financial-planner.webp',
    imageAlt: 'FinPlanner homepage showing a sample spendable cash calculation.',
    highlight: [
      'Month-end payments',
      'A payment due on 31 January can fall on 28 February and return to 31 March.',
      'The calculator uses the original start date for every recurrence, so shorter months do not shift future payments.',
    ],
    caseStudy: [
      {
        heading: 'One liability, two signs',
        body: 'Keeping card liabilities positive inside calculations avoids double-negative spendable cash errors. Only the display layer applies a minus sign.',
      },
      {
        heading: 'Revisiting a budget with Redis',
        body: 'Cache-aside reads check Upstash Redis first before falling back to Neon PostgreSQL, cutting repeated database reads by roughly 40%.',
      },
      {
        heading: 'Predictable deployments',
        body: 'Versioned Flyway SQL scripts replaced EF Core migrations so schema changes can be reviewed directly in Git alongside xUnit and Cypress checks.',
      },
    ],
    updatedAt: '2026-12-20T00:00:00Z',
    architecture: {
      overview: 'Separate Angular PWA frontend on Cloudflare Pages communicating with a .NET Core API on Render, Neon PostgreSQL, Upstash Redis, and Brevo.',
      components: [
        { name: 'Angular PWA', role: 'Spendable cash calculator, shared bill splits, and offline-friendly UI.' },
        { name: '.NET Core API', role: 'Recurrence engine, hosted daily worker, and Flyway-managed domain logic.' },
        { name: 'PostgreSQL + Redis', role: 'Neon stores authoritative ledger records; Upstash Redis caches budget views.' },
      ],
      dataFlow: [
        'User opens budget dashboard in Angular PWA',
        'API checks Upstash Redis cache for summary key',
        'On miss, queries Neon PostgreSQL and populates TTL cache',
        'Hosted worker evaluates daily recurring commitments on startup/schedule',
      ],
      mermaid: `flowchart LR
  UI["Angular PWA\n(Cloudflare Pages)"] --> API[".NET Core API\n(Render)"]
  API --> REDIS["Upstash Redis\n(Cache-Aside)"]
  REDIS -->|miss| PG["Neon PostgreSQL\n(Flyway SQL)"]
  API --> WORKER["Daily Hosted Worker"]
  API --> BREVO["Brevo Email"]`,
    },
    roadmap: [
      {
        id: 'fp-rm-1',
        title: 'Flyway migration pipeline & Redis cache-aside',
        description: 'Versioned SQL migrations and cached budget reads reducing repeat DB hits.',
        projectSlug: 'live-financial-planner',
        projectName: 'FinPlanner',
        status: 'Shipped',
        targetQuarter: '2026 Q2',
      },
      {
        id: 'fp-rm-2',
        title: 'Statement imports & investment start-date modeling',
        description: 'Improved CSV import flow and accurate start-date handling for investment growth.',
        projectSlug: 'live-financial-planner',
        projectName: 'FinPlanner',
        status: 'In Progress',
        targetQuarter: '2027 Q1',
      },
      {
        id: 'fp-rm-3',
        title: 'Bulk transaction entry & year-end recap',
        description: 'Batch entry tools and annual financial summary report.',
        projectSlug: 'live-financial-planner',
        projectName: 'FinPlanner',
        status: 'Planned',
        targetQuarter: '2027 Q2',
      },
    ],
  },
  {
    slug: 'healthos',
    name: 'HealthOS',
    tagline: 'Endurance training dashboard for workouts, time in zones, and goal progress.',
    summary: 'Training analytics platform connecting activity streams, 90-day intensity zone distributions, recovery evaluations, and adaptive workout planning.',
    category: 'Fitness analytics',
    status: 'Active',
    featured: true,
    technologies: ['Angular', 'Training load', 'Zone analysis', 'Recovery', 'Workout planning'],
    liveUrl: 'https://healthos.ska97homelab.uk',
    highlight: [
      'Training zones',
      'Review how much of a workout fell into each intensity zone.',
      'The goal view explicitly distinguishes zero minutes in a zone from missing history gaps.',
    ],
    caseStudy: [
      {
        heading: 'Inspecting a session beyond distance',
        body: 'Separates basic workout metadata, recorded streams, power curve, and zone breakdowns so intensity distribution tells the real story.',
      },
      {
        heading: '90-day gap awareness',
        body: 'Empty history returns an explicit data-gap state instead of falsely rendering zero minutes of training in a zone.',
      },
    ],
    updatedAt: '2026-12-18T00:00:00Z',
    architecture: {
      overview: 'Modular Angular analytics UI backed by activity stream, zone calculation, and adaptive readiness services.',
      components: [
        { name: 'Activity Service', role: 'Separates summary metadata, streams, power curve, and time-in-zones.' },
        { name: 'Goal & Calendar UI', role: '90-day zone distribution, workout library, and planning calendar.' },
        { name: 'Adaptive Service', role: 'Recovery evaluations, progression levels, and decision log.' },
      ],
      dataFlow: [
        'Fetch workouts within the requested date range',
        'Load streams and compute power curve & intensity zones',
        'Aggregate 90-day zone breakdown with explicit missing-data handling',
        'Surface readiness & coaching context alongside completed rides',
      ],
      mermaid: `flowchart LR
  SYNC["Workout Streams"] --> ACT["Activity Service"]
  ACT --> ZONES["Zone & Power Curve"]
  ZONES --> GOAL["90-Day Goal View"]
  ACT --> ADAPT["Adaptive Recovery"]
  ADAPT --> GOAL`,
    },
    roadmap: [
      {
        id: 'hos-rm-1',
        title: '90-day zone breakdown with gap detection',
        description: 'Accurate handling of empty training history vs zero zone minutes.',
        projectSlug: 'healthos',
        projectName: 'HealthOS',
        status: 'Shipped',
        targetQuarter: '2026 Q3',
      },
      {
        id: 'hos-rm-2',
        title: 'Adaptive progression explanations',
        description: 'Richer decision-log context linked to weekly recovery evaluations.',
        projectSlug: 'healthos',
        projectName: 'HealthOS',
        status: 'In Progress',
        targetQuarter: '2027 Q1',
      },
    ],
  },
  {
    slug: 'homelab-infrastructure',
    name: 'Homelab Infrastructure',
    tagline: 'Docker Compose stacks running self-hosted services on a single home server.',
    summary: 'Layered Compose repository running Immich, Paperless, Forgejo, Uptime Kuma, and Portainer (30+ containers) over Cloudflare Tunnel and Tailscale.',
    category: 'Infrastructure',
    status: 'Active',
    featured: true,
    technologies: ['Docker Compose', 'Forgejo', 'Uptime Kuma', 'Portainer', 'OpenWrt', 'Cloudflare Tunnel', 'Tailscale'],
    repoUrl: 'https://github.com/SMARTSKA97/homelab-infra',
    highlight: [
      'Service boundaries',
      'Shared databases and caches support several self-hosted applications.',
      'Separate Compose stacks isolate networking, shared services, and apps for clean reviews.',
    ],
    caseStudy: [
      {
        heading: 'Three-path network access',
        body: 'Public access flows through Cloudflare Tunnel, private remote devices use Tailscale, and LAN devices hit the server directly.',
      },
      {
        heading: 'Operational checks',
        body: 'Git history tracks every Compose change while Uptime Kuma verifies application responsiveness beyond container uptime.',
      },
    ],
    updatedAt: '2026-12-15T00:00:00Z',
    architecture: {
      overview: 'Ubuntu Server (Core i3, 16 GB RAM) hosting layered Docker Compose stacks for core infra, shared DB/cache, and user apps.',
      components: [
        { name: 'Network Layer', role: 'Cloudflare Tunnel (outbound), Tailscale mesh, and OpenWrt LAN routing.' },
        { name: 'Shared Services', role: 'Central databases and caches started before dependent applications.' },
        { name: 'Application Stacks', role: 'Immich, Paperless, Forgejo, Portainer, and Uptime Kuma monitoring.' },
      ],
      dataFlow: [
        'Public request enters Cloudflare Tunnel -> reverse proxy -> app stack',
        'Private remote request routes over Tailscale encrypted mesh',
        'Uptime Kuma probes HTTP endpoints and alerts on real availability',
      ],
      mermaid: `flowchart TD
  PUB["Public Browser"] --> CFT["Cloudflare Tunnel"]
  PRIV["Remote Device"] --> TS["Tailscale Mesh"]
  LAN["Local LAN"] --> HOST["Ubuntu Server (16 GB)"]
  CFT --> HOST
  TS --> HOST
  HOST --> SHARED["Shared DB & Cache"]
  HOST --> APPS["Immich · Paperless · Forgejo"]
  HOST --> KUMA["Uptime Kuma"]`,
    },
    roadmap: [
      {
        id: 'hl-rm-1',
        title: 'Layered Compose stacks with Uptime Kuma',
        description: '30+ containers organized by dependency layer with Git-tracked configs.',
        projectSlug: 'homelab-infrastructure',
        projectName: 'Homelab Infrastructure',
        status: 'Shipped',
        targetQuarter: '2026 Q2',
      },
    ],
  },
  {
    slug: 'ultra-yatra-blog',
    name: 'Ultra Yatra',
    tagline: 'Endurance journal covering long rides, nutrition, gear, and recovery.',
    summary: 'Static Astro journal synced from Notion at build time and served on Cloudflare Pages — readable even when Notion is offline.',
    category: 'Publishing',
    status: 'Active',
    featured: false,
    technologies: ['Astro', 'Notion', 'Cloudflare Pages', 'Markdown'],
    repoUrl: 'https://github.com/SMARTSKA97/Ultra-Yatra',
    liveUrl: 'https://ultra-yatra.ska97homelab.uk/',
    image: '/projects/ultra-yatra.webp',
    imageAlt: 'Ultra Yatra journal and the Tour de Bengal series.',
    highlight: [
      'Static publishing',
      'Readers can open a published ride report even when Notion is unavailable.',
      'Astro reads only explicitly published entries at build time and mirrors inline media.',
    ],
    updatedAt: '2026-12-10T00:00:00Z',
    architecture: {
      overview: 'Notion authoring workspace gated by an explicit import script feeding static Astro builds on Cloudflare Pages.',
      components: [
        { name: 'Notion Source', role: 'Authoring space separating drafts from explicitly published ride reports.' },
        { name: 'Import Script', role: 'Derives slugs/excerpts and downloads cover & inline images locally.' },
        { name: 'Astro + Cloudflare Pages', role: 'Pre-renders static HTML with zero runtime Notion dependency.' },
      ],
      dataFlow: [
        'Filter Notion pages by explicit Published status',
        'Download cover/inline media into local assets',
        'Generate static HTML archive via Astro build',
      ],
      mermaid: `flowchart LR
  NOTION["Notion Drafts"] -->|status=Published| IMPORT["Import Script"]
  IMPORT --> ASSETS["Markdown + Local Images"]
  ASSETS --> ASTRO["Astro Static Build"]
  ASTRO --> CF["Cloudflare Pages"]`,
    },
    roadmap: [],
  },
  {
    slug: 'zenigma',
    name: 'Zenigma',
    tagline: 'Daily logic and word puzzles with offline practice, streaks, and leaderboards.',
    summary: 'Web puzzle suite (Crowns, Sudoku variants, Word Guess) pairing offline Angular practice with server-validated .NET API streaks and hard mode.',
    category: 'Games',
    status: 'Active',
    featured: false,
    technologies: ['Angular', '.NET Core', 'PostgreSQL', 'Daily puzzles', 'Offline play'],
    repoUrl: 'https://github.com/SMARTSKA97/Zenigma',
    liveUrl: 'https://zenigma.ska97homelab.uk',
    image: '/projects/zenigma.webp',
    imageAlt: 'Zenigma guest dashboard with daily challenges and quests.',
    highlight: [
      'Fair guesses',
      'An invalid word leaves the player’s remaining guesses untouched.',
      'Server-side tests verify hard mode enforcement and hidden answers until completion.',
    ],
    updatedAt: '2026-12-12T00:00:00Z',
    architecture: {
      overview: 'Offline-capable Angular client synced with a .NET Core API and PostgreSQL for daily challenges, streak boundaries, and leaderboards.',
      components: [
        { name: 'Angular Client', role: 'Interactive puzzle boards, offline practice mode, and streak display.' },
        { name: '.NET Core API', role: 'Validates guesses, hard mode rules, and UTC streak continuity.' },
        { name: 'PostgreSQL', role: 'Stores daily challenges, user streaks, and leaderboard entries.' },
      ],
      dataFlow: [
        'Player submits a guess or completes a daily puzzle',
        'API validates dictionary membership and hard mode constraints',
        'Updates streak while preserving best historical run',
      ],
      mermaid: `flowchart LR
  CLIENT["Angular PWA"] -->|submit guess| API[".NET Core API"]
  API --> RULES["Word & Hard-Mode Gate"]
  RULES --> PG["PostgreSQL Streaks"]`,
    },
    roadmap: [],
  },
  {
    slug: 'lifeos',
    name: 'LifeOS',
    tagline: 'Shared identity and feedback portal for independent personal apps.',
    summary: 'SSO hub and feedback portal allowing FinPlanner, HealthOS, and future tools to keep separate databases and release schedules.',
    category: 'Productivity',
    status: 'Active',
    featured: false,
    technologies: ['Angular', '.NET Core', 'PostgreSQL', 'Flyway', 'Single sign-on', 'Feedback'],
    repoUrl: 'https://github.com/SMARTSKA97/LifeOS',
    highlight: [
      'Independent releases',
      'Finance and health tools can follow different release schedules.',
      'Each application owns its domain database while sharing identity through SSO.',
    ],
    updatedAt: '2026-12-08T00:00:00Z',
    architecture: {
      overview: 'Clean-architecture .NET identity & feedback hub paired with an Angular portal and its own Flyway-managed PostgreSQL schema.',
      components: [
        { name: 'Identity Hub', role: 'Single sign-on across personal apps without tight domain coupling.' },
        { name: 'Feedback & Timeline', role: 'Captures product suggestions and tracks status to release.' },
        { name: 'PostgreSQL Schema', role: 'Isolated schema managed via versioned Flyway scripts.' },
      ],
      dataFlow: [
        'User signs in once via LifeOS portal',
        'Connected apps validate shared identity claims',
        'Feedback items flow into admin triage and public timeline',
      ],
      mermaid: `flowchart TD
  USER["User"] --> LIFEOS["LifeOS SSO & Feedback Hub"]
  LIFEOS --> FP["FinPlanner DB"]
  LIFEOS --> HOS["HealthOS DB"]
  LIFEOS --> ZEN["Zenigma DB"]`,
    },
    roadmap: [],
  },
  {
    slug: 'groupcart',
    name: 'GroupCart',
    tagline: 'Coordinate shared orders, split final bills, and track UPI payments.',
    summary: 'Real-time group ordering session app using server-sent events, privacy-aware item views, rounding-safe splits, and dynamic UPI QR codes.',
    category: 'Collaboration',
    status: 'Active',
    featured: false,
    technologies: ['Shared carts', 'Server-sent events', 'UPI', 'PWA', 'Settlement'],
    repoUrl: 'https://github.com/SMARTSKA97/groupcart',
    highlight: [
      'Live order updates',
      'Groups follow cart changes and pending payments in real time.',
      'Server-sent events push updates while separate confirmation settles balances.',
    ],
    updatedAt: '2026-11-28T00:00:00Z',
    architecture: {
      overview: 'Lightweight PWA broadcasting session order and settlement state via Server-Sent Events.',
      components: [
        { name: 'SSE Stream', role: 'Real-time order and payment status updates to connected browsers.' },
        { name: 'Split Engine', role: 'Equal, proportional, or custom splits with rounding correction.' },
        { name: 'UPI Settlement', role: 'Generates deep links & QR codes; explicit confirmation marks paid.' },
      ],
      dataFlow: [
        'Participants add items to shared session',
        'SSE broadcasts live anonymized updates',
        'Final checkout fees split with rounding correction',
        'Participants pay via UPI QR; organizer confirms receipt',
      ],
    },
    roadmap: [],
  },
  {
    slug: 'cyclinganalyser',
    name: 'CyclingAnalyser',
    tagline: 'Streamlit workspace for comparing repeated efforts inside a recorded ride.',
    summary: 'CSV-to-workout analytics tool with editable power thresholds, gap-merging interval detection, normalized power, and zone comparisons.',
    category: 'Fitness analytics',
    status: 'Active',
    featured: false,
    technologies: ['Python', 'Streamlit', 'pandas', 'Plotly', 'Power analysis'],
    repoUrl: 'https://github.com/SMARTSKA97/CyclingAnalyser',
    highlight: [
      'Interval analysis',
      'Isolate any stretch of a ride directly on the timeline.',
      'Edit boundaries, names, and notes in the block table before comparing efforts.',
    ],
    updatedAt: '2026-11-20T00:00:00Z',
    architecture: {
      overview: 'Interactive Python/Streamlit data pipeline from raw ride CSVs to editable interval templates.',
      components: [
        { name: 'CSV Mapper', role: 'Verifies time/power columns before downstream calculations.' },
        { name: 'Interval Detector', role: 'Smooths power, applies thresholds, and merges brief coasting gaps.' },
        { name: 'Plotly Comparison', role: 'Compares normalized power and time-in-zones across blocks.' },
      ],
      dataFlow: [
        'Import CSV and confirm column mapping',
        'Detect and refine interval blocks on timeline',
        'Compute normalized power & zone metrics per block',
      ],
    },
    roadmap: [],
  },
  {
    slug: 'cubetrainer',
    name: 'CubeTrainer',
    tagline: 'Speedcubing timer and algorithm trainer with recall tracking.',
    summary: 'Competition-style solve timer with Ao5 DNF handling, case diagrams, move playback, and PostgreSQL-backed learning progress.',
    category: 'Learning',
    status: 'Active',
    featured: false,
    technologies: ['Angular', 'ASP.NET Core', 'PostgreSQL', 'Move playback', 'Recall practice'],
    repoUrl: 'https://github.com/SMARTSKA97/CubeTrainer',
    liveUrl: 'https://cubetrainer.ska97homelab.uk',
    image: '/projects/cubetrainer.webp',
    imageAlt: 'CubeTrainer algorithm library with case diagrams and training controls.',
    highlight: [
      'Practice progress',
      'Track each algorithm case as unlearned, learning, or finished.',
      'API validates case IDs and statuses per user before persisting to PostgreSQL.',
    ],
    updatedAt: '2026-11-18T00:00:00Z',
    architecture: {
      overview: 'Angular practice client with scramble previews and inspection timing backed by an ASP.NET Core progress API.',
      components: [
        { name: 'Solve Timer', role: 'Hold-to-arm gesture, 15s inspection, +2s/DNF penalties, Ao5 engine.' },
        { name: 'Case Trainer', role: 'Interactive orientation and move-by-move playback.' },
        { name: 'Progress API', role: 'Validates and stores per-user algorithm state in PostgreSQL.' },
      ],
      dataFlow: [
        'Arm and release timer with optional inspection countdown',
        'Compute Ao5 dropping best/worst and handling DNFs',
        'Save algorithm mastery status via ASP.NET Core API',
      ],
    },
    roadmap: [],
  },
  {
    slug: 'chronora',
    name: 'Chronora',
    tagline: 'Adaptive Windows wallpaper with wall-clock photo rotation and countdown.',
    summary: 'Offline Lively Wallpaper companion storing photos in IndexedDB, syncing rotation slots after sleep, and adapting clock contrast to each photo.',
    category: 'Desktop',
    status: 'Active',
    featured: false,
    technologies: ['JavaScript', 'IndexedDB', 'Canvas', 'Lively Wallpaper'],
    repoUrl: 'https://github.com/SMARTSKA97/Chronora',
    highlight: [
      'Local photo storage',
      'Personal photos stay available across restarts even if folders move.',
      'IndexedDB caches images locally so the wallpaper runs fully offline.',
    ],
    updatedAt: '2026-11-10T00:00:00Z',
    architecture: {
      overview: 'Fully local HTML/Canvas wallpaper powered by IndexedDB photo storage and wall-clock scheduling.',
      components: [
        { name: 'IndexedDB Store', role: 'Persists selected images offline independent of source folders.' },
        { name: 'Wall-Clock Scheduler', role: 'Snaps rotation back to exact time slots after laptop sleep.' },
        { name: 'Color Engine', role: 'Samples canvas brightness/hues to keep countdown text readable.' },
      ],
      dataFlow: [
        'Select local photo folder and target milestone timestamp',
        'Persist photos into IndexedDB store',
        'Cross-fade layers on wall-clock boundaries with adaptive ink',
      ],
    },
    roadmap: [],
  },
  {
    slug: 'mdviewer',
    name: 'mdviewer',
    tagline: 'Local-first Markdown workspace with YAML properties, search, and JSON backup.',
    summary: 'IndexedDB-backed note workspace turning the same Markdown note into a document, table row, or card with live theme-aware diagrams.',
    category: 'Productivity',
    status: 'Active',
    featured: false,
    technologies: ['Angular', 'Markdown', 'IndexedDB', 'YAML', 'Diagrams'],
    repoUrl: 'https://github.com/SMARTSKA97/mdviewer',
    liveUrl: 'https://mdviewer.ska97homelab.uk',
    highlight: [
      'Workspace portability',
      'Move an entire workspace between browsers using JSON export/import.',
      'Full-text search returns snippets and line numbers across all notes.',
    ],
    updatedAt: '2026-11-05T00:00:00Z',
    architecture: {
      overview: 'Browser-local Angular workspace parsing YAML frontmatter, indexing full-text search, and redrawing embedded diagrams on theme change.',
      components: [
        { name: 'YAML Service', role: 'Round-trips structured frontmatter lists and properties.' },
        { name: 'Search Index', role: 'Snippet and line-number matching across workspace documents.' },
        { name: 'Backup Service', role: 'Exports/imports full IndexedDB workspace as portable JSON.' },
      ],
      dataFlow: [
        'Edit Markdown or YAML properties in Angular UI',
        'Persist document into IndexedDB and update search snippets',
        'Export JSON snapshot for cross-browser portability',
      ],
    },
    roadmap: [],
  },
  {
    slug: 'daily-deploy-web',
    name: 'Daily Deploy',
    tagline: 'Static-first engineering publication, journal, and editorial studio.',
    summary: 'Contract-validated Notion publishing pipeline feeding an Astro static site with incremental sync, media mirroring, and Neon Postgres analytics.',
    category: 'Developer tools',
    status: 'Active',
    featured: false,
    technologies: ['Astro', 'TypeScript', 'Notion', 'Cloudflare', 'Neon Postgres', 'RSS'],
    repoUrl: 'https://github.com/SMARTSKA97/TheDailyDeploy',
    liveUrl: 'https://thedailydeploy.ska97homelab.uk',
    image: '/projects/daily-deploy.webp',
    imageAlt: 'Daily Deploy homepage with the engineering activity map.',
    highlight: [
      'Publishing changes',
      'Updates and unpublishes are handled cleanly as part of incremental sync.',
      'Revision-locked writes prevent stale saves from overwriting newer Notion edits.',
    ],
    updatedAt: '2026-12-23T00:00:00Z',
    architecture: {
      overview: 'Strict contract-validated pipeline separating private drafting in Notion/Studio from the public static Astro site and opt-in Neon Postgres analytics.',
      components: [
        { name: 'Contract Gate', role: 'Ajv draft-07 schema checks blocking drafts, synthetic records, and mismatched revisions.' },
        { name: 'Editorial Studio', role: 'Protected Astro SSR workbench for review, scheduling, and ZIP export.' },
        { name: 'Public Site + Neon', role: 'Static Astro pages with opt-in Neon Postgres aggregate analytics & feedback.' },
      ],
      dataFlow: [
        'Draft and approve entry in Notion / Daily Deploy Studio',
        'Contract gate validates public schema & approved revision',
        'Incremental sync mirrors media and updates manifest',
        'Astro builds static pages served via Cloudflare Static Assets',
      ],
      mermaid: `flowchart LR
  NOTION["Notion / Studio"] --> GATE["Contract Gate\n(Ajv draft-07)"]
  GATE -->|approved only| SYNC["Incremental Sync\n+ Media Mirror"]
  SYNC --> ASTRO["Astro Static Build"]
  ASTRO --> EDGE["Cloudflare Assets"]
  EDGE -.opt-in.-> NEON["Neon Postgres\n(dailydeploy schema)"]`,
    },
    roadmap: [
      {
        id: 'dd-rm-1',
        title: 'Portfolio design system & Neon analytics foundation',
        description: 'Lime/obsidian theme, Mermaid diagrams, git commit heatmap, and opt-in Neon Postgres analytics.',
        projectSlug: 'daily-deploy-web',
        projectName: 'Daily Deploy',
        status: 'Shipped',
        targetQuarter: '2026 Q4',
      },
      {
        id: 'dd-rm-2',
        title: 'Automated end-of-day git commit sync pipeline',
        description: 'Scheduled job aggregating commit counts across all active personal repositories into data/activity/git-commits.json.',
        projectSlug: 'daily-deploy-web',
        projectName: 'Daily Deploy',
        status: 'In Progress',
        targetQuarter: '2027 Q1',
      },
    ],
  },
  {
    slug: 'developer-intelligence',
    name: 'DeveloperIntelligence',
    tagline: 'Discover distinct engineering stories inside commit history without losing edits.',
    summary: 'Concept and workflow separating feature discovery from draft history so repeated repository scans preserve human-edited reasoning.',
    category: 'Developer tools',
    status: 'Active',
    featured: false,
    technologies: ['Feature discovery', 'Draft history', 'Notion', 'Git analysis'],
    highlight: [
      'Feature discovery',
      'One commit can contain several separate stories worth documenting.',
      'Separating discovery from draft history ensures rescans never overwrite edited prose.',
    ],
    updatedAt: '2026-12-01T00:00:00Z',
    architecture: {
      overview: 'Two-stage pipeline decoupling raw commit/feature extraction from human-curated editorial drafts.',
      components: [
        { name: 'Discovery Pass', role: 'Splits multi-feature commits into distinct story candidates.' },
        { name: 'Draft History', role: 'Preserves author reasoning across subsequent repository scans.' },
      ],
      dataFlow: [
        'Inspect new commits and extract distinct story candidates',
        'Queue candidates without mutating existing edited drafts',
        'Promote selected stories into Daily Deploy review queue',
      ],
      mermaid: `flowchart LR
  GIT["Git History"] --> DISC["Feature Discovery"]
  DISC --> QUEUE["Story Candidates"]
  QUEUE --> DRAFT["Human-Edited Drafts"]
  DRAFT --> PUB["Daily Deploy Queue"]`,
    },
    roadmap: [
      {
        id: 'di-rm-1',
        title: 'Idempotent multi-story discovery',
        description: 'Preserve draft edits cleanly across repeated scans.',
        projectSlug: 'developer-intelligence',
        projectName: 'DeveloperIntelligence',
        status: 'Planned',
        targetQuarter: '2027 Q1',
      },
    ],
  },
];
