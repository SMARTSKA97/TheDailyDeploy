# PROGRESS.md — Daily Deploy & Studio

## Current Status: Studio Phases A–E Complete (Ready for Pre-Deploy Review)

### Completed Milestones
- **Public Portfolio & Contract v1.0.0 Consumer**: Static Astro 7.5.1 site (19 prerendered routes), Ajv draft-07 gate, sanitizer, durable media sync, persistent manifest, and CI/CD workflows.
- **Studio Phase A**: Cloudflare Access + localhost dev auth, CSRF/host middleware, 7-database live Notion reader, Dashboard, and core Studio views.
- **Studio Phase B**: Notion write-back (`409 Conflict` + revision bump + approval invalidation + read-back verification), Weekly/List Content Calendar with drag-and-drop, bulk reschedule, `.ics` export, Story Detail, Independent Platform Variant Editor.
- **Studio Phase C**: Media Studio (magic-byte check, SVG sanitization, SHA-256 deduplication, private proxy, clearance gate), Exact Daily Deploy Article Preview (Desktop/Tablet/Mobile + SEO/OG preview), Platform Publishing Assistant (X thread splitting, copy, manual schedule confirm), Guided Weekly Review Mode.
- **Studio Phase D & E**:
  - Website Deployment Controls (`/studio/publications/` + `POST /api/studio/publications/approve/`): Explicit revision approval (`Public Approval = true`, `Approved Revision = Revision`, `Status = Available to Deploy`), archival/unpublishing, and manifest history + live URLs.
  - Historical Content & Backlog (`/studio/backlog/`): Project-specific episode numbering (`#1`, `#2`, ...), search, project/status filtering, and `/` keyboard shortcut.
  - Analytics & Exports (`/studio/analytics/`, `GET /api/studio/analytics/export/`, `GET /api/studio/export/weekly-package/`): Formula-safe CSV export (`toSafeCsvCell`) and weekly JSON publishing package export.
- **Developer Intelligence Phase 4 Integration**:
  - Private Notion Attachment Proxy (`src/lib/studio/notion-media-proxy.ts`, `GET /api/studio/media/notion-file/[pageId]/`): Streams Notion `file`/`image` block attachments behind Studio auth, auto-refreshes expiring Notion S3 URLs within a 60s margin, and never leaks signed URLs to the browser.
  - Project-Wise Backlog (`/studio/backlog/`): Recent (14d) vs Historical filter, Unused Candidates (`147`) vs Active Reserve (`21`) filter, and project breakdown pills across all 13 projects.
  - Weekly Automation Reports (`/studio/reports/`): Live inventory and platform reserve coverage computed from Notion (`168` stories, `69` drafts, `21` publications, `9` media assets).


### Completed Milestones (Public Site Redesign + Neon + Studio Orchestration Foundation)
- **Public Site Redesign (Portfolio-Inspired, Frozen & Verified)**: Obsidian/lime theme, self-hosted Geist Variable font, 320px–1440px+ responsive layouts, bespoke SVG `ProjectArt`, 13 synced personal projects, tabbed **Code activity / Published updates** heatmap (`npm run sync:git`, 392 commits across 9 repos), Mermaid diagrams, tabbed project pages, modern `/roadmap/`, `/activity/`, redesigned `/about/` with 17-certificate viewer + `resume.pdf`, simplified `/privacy/`, sticky TOC, copy-code/copy-link/share/bookmarks, and weighted project search ranking.
- **Neon Postgres Public Analytics & Feedback**: Dedicated `dailydeploy` schema (`neon/dailydeploy.sql`), opt-in GPC/DNT-respecting client (`view`, `active`, `engagement`, `click` with consent-reset timer), trailing-slash safe routes using `getRuntimeEnv()`, hourly + custom historical dates, milestone dates, previous-period deltas, 15s auto-refresh, formula-safe full CSV export, and private feedback inbox.
- **Studio Multi-Platform Publishing Foundation**:
  - `STUDIO_ARCHITECTURE.md` (source-of-truth matrix, Mermaid state machine, security & API feasibility)
  - `neon/studio.sql` (settings, encrypted accounts, approval-bound jobs, receipts, metrics, audit log)
  - `src/lib/studio/credentials.ts` (`AES-256-GCM` envelope encryption + masking)
  - `src/lib/studio/adapters.ts` (6 automated dry-run safe adapters + 3 compliant manual queue destinations)
  - `src/lib/studio/orchestrator.ts` (SHA-256 approval hash, lease guard, global pause switch, ambiguous reconciliation, exponential backoff)
  - `src/pages/api/studio/orchestrator/capabilities.ts` (auth-gated capability readout)
  - `tests/studio-orchestrator.test.mjs` (isolated synthetic tests)
- **Stabilization Milestone (from commit `53756f3` review)**:
  - Fixed `src/lib/studio/notion-creator.ts`: RFC-4122 UUID `Stable ID`, strictly database-specific payloads per `contract/databases.json` (`Notes` + `Backlog` for journals; no unsupported fields), removed publications-DB fallback, added `NOTION_PARENT_PAGE_ID` DB discovery, auto-linked companion `Content Calendar` `Entry` for website publications, idempotent `Stable ID` lookup, and `GET /pages/{id}` read-back verification.
  - Fixed `src/pages/studio/new.astro`: Redirects to `editorUrl` (`/studio/editor/{pageId}/?kind=publication|journal|story|calendar`) and sends per-form `idempotencyKey`.
  - Added versioned SQL migration `neon/migrations/002_studio_job_hardening.sql` (and synced `neon/studio.sql`) adding `destination_account_id`, `'social-post'`, `'dry-run'`, `schema_migrations`, and `publication_jobs_lease_idx`.
  - Hardened `src/lib/studio/job-repo.ts`: single-CTE atomic `createPublicationJob`, `setGlobalPause`, `persistJobOutcome` (with lease-owner enforcement, no longer relying on sequential HTTP `batch()`), `reconcileInterruptedPublishingJobs`, `rescheduleJob`, `cancelJob`, expired `claimed` lease recovery in `claimDueJobs`, and full `destinationAccountId` + ordered `mediaBindings` preservation.
  - Consolidated `src/lib/studio/zip.ts` to re-export canonical DEFLATE `src/lib/studio/zip-writer.ts`.
  - Added `src/lib/studio/scheduled-worker.ts` (global pause check, interrupted-job reconciliation, atomic claim, authoritative Notion revalidation hook, lease-guarded outcome persistence; no AI dependency).
  - Fixed `.github/workflows/publish.yml` conditions for `schedule` vs `workflow_dispatch` (keeping `schedule:` commented out until authorized).
  - Added `tests/stabilization-milestone.test.mjs` (7 tests, total **76/76 passed**).
