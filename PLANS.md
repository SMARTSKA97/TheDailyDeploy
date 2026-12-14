# PLANS.md — Daily Deploy Implementation Plan

## Phase 0: Repository Audit & Contract Ingestion (Completed)
- Audited existing Astro 6.4.7 minimal starter (`index.astro`, `about.astro`, `blog.astro`, `posts/post-1..3.md`).
- Identified missing HTML document shells in `about.astro` and `blog.astro`, duplicate `<h1>`, missing layouts, missing SEO/RSS/sitemap, and unnecessary `workerd`/KV server runtime.
- Copied `INTEGRATION_CONTRACT.md` (v1.0.0) and `contract/` schemas into `TheDailyDeploy`.
- Configured pure static Astro build (`output: 'static'`) with Cloudflare Static Assets (`wrangler.jsonc`).

## Phase 1: Notion Consumer & Publishing Infrastructure
- Implement `src/lib/publishing/contract.mjs`: Ajv draft-07 + `ajv-formats` validation for `candidate.schema.json` and `public.schema.json`, plus mandatory cross-field (`approvedRevision === revision`) and UTC clock (`dueAt <= now`) checks.
- Implement `src/lib/publishing/sanitizer.mjs`: Public field allowlisting (strictly `public.schema.json` keys), UTF-8 CommonMark rendering via `marked` with raw HTML disabled/escaped, and URL protocol/host sanitization.
- Implement `src/lib/publishing/media-sync.mjs`: Durable media validation (HTTPS, reviewed host, no query/fragment, non-private) and local mirroring into `public/media/publications/`.
- Implement `src/lib/publishing/manifest.mjs`: Persistent `data/publications/manifest.json` + `entries/*.json`, incremental claim tracking `(id, revision)`, preservation of previously published content, and explicit unpublishing (`Archived`).
- Implement `src/lib/publishing/notion-client.mjs`: Least-privilege Notion REST API consumer for `Daily Deploy Publications`, linked `Content Calendar`, and cleared `Media Library` records, plus offline mock fixture mode.
- Implement CLI scripts: `scripts/publish-sync.mjs`, `scripts/confirm-deployment.mjs`, `scripts/verify-deployment.mjs`.

## Phase 2: Modular Content Provider & Portfolio/Journal Website
- Implement `src/lib/content/` (`types.ts`, `provider.ts`, `mock-provider.ts`, `published-provider.ts`, `index.ts`).
- Build responsive, accessible Light/Dark design system (`src/styles/global.css`, `src/layouts/BaseLayout.astro`).
- Implement pages:
  - `/` (Homepage: intro, featured projects, latest journal/publications, computed stats, GitHub-style activity heatmap)
  - `/projects/` & `/projects/[slug]/` (Directory with search/tech filtering, architecture sections, roadmaps)
  - `/journal/` & `/journal/[slug]/` (Chronological timeline, Notion-synced publications + journal entries, activity heatmap)
  - `/articles/` & `/articles/[slug]/` (Technical articles, reading time, related articles, tag filtering)
  - `/changelog/` (Feature & bug-fix releases)
  - `/roadmap/` (Public project roadmaps)
  - `/about/` (Experience, skills, social links, static resume download)
  - `/rss.xml`, `/sitemap.xml`, `/404.html`
- Preserve legacy `/blog/` and `/posts/post-1..3/` routes with proper layout/redirects or clean rendering so existing links do not break.

## Phase 3: CI/CD, Testing & Verification
- Add `.github/workflows/ci.yml` and `.github/workflows/publish.yml` (scheduled trigger gated/disabled until credentials & approval).
- Write automated tests in `tests/` using `node:test`.
- Run `npm test`, `npm run build`, and browser/Playwright or live browser verification with screenshots.
- Complete `TEST_REPORT.md`, `PROGRESS.md`, `HANDOVER.md`, and `BLOCKERS.md`.
