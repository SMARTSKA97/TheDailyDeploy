# HANDOVER.md — Next Steps & Deployment Requirements

## Current State
- **Public Daily Deploy Website (Complete & Verified):** Portfolio-inspired obsidian/lime theme, self-hosted Geist Variable font, responsive 320px–1440px+ layouts, bespoke SVG project artwork (`ProjectArt`), 13 synced personal projects, tabbed **Code activity / Published updates** heatmap (`data/activity/git-commits.json`, 392 commits across 9 repos), Mermaid diagrams, tabbed project detail pages, modern `/roadmap/`, `/activity/`, redesigned `/about/` (Experience, Skills, Education, 17 Certifications with modal PDF viewer, Résumé PDF), plain-language `/privacy/`, opt-in **Neon Postgres** analytics (`dailydeploy` schema, hourly + custom historical dates + milestones + deltas + active pulse + engagement duration + click tracking), 6-tab lazy-loaded Visitor Dashboard, and private Feedback dialog.
- **Daily Deploy Studio (Existing Phases A–E + New Multi-Platform Orchestration Foundation):**
  - Architecture & field ownership spec: [STUDIO_ARCHITECTURE.md](STUDIO_ARCHITECTURE.md)
  - Durable Neon Postgres migration: [neon/studio.sql](neon/studio.sql) (`studio_settings`, `platform_accounts`, `publication_jobs`, `publication_receipts`, `platform_metrics`, `studio_audit_log`)
  - AES-256-GCM credential encryption: `src/lib/studio/credentials.ts`
  - Replaceable platform adapters (6 automated dry-run safe + 3 manual queue for Instagram/Hashnode/Reddit): `src/lib/studio/adapters.ts`
  - Manual content creation: `src/lib/studio/notion-creator.ts`, `POST /api/studio/content/create/`, `/studio/new/` (UUID `Stable ID`, database-specific payloads per `contract/databases.json`, no fallback routing, `NOTION_PARENT_PAGE_ID` discovery, companion `Content Calendar` `Entry` linking, idempotency lookup, read-back verification, `?kind=` editor redirects)
  - Versioned SQL migrations: [neon/migrations/002_studio_job_hardening.sql](neon/migrations/002_studio_job_hardening.sql) & [neon/migrations/003_publishing_lifecycle.sql](neon/migrations/003_publishing_lifecycle.sql) (adds `dispatched`/`deploying`/`verifying`, `workflow_run_id`, `external_ref`, `verified_url`, and lease index)
  - Studio Publishing Centre: `/studio/publishing/` + `/api/studio/jobs/{list,enqueue,cancel,run-cycle,pause,verify}`
  - Pre-call publishing lock (`markJobPublishing`), verified receipt persistence (`recordVerifiedWebsitePublication`), and `outcome: 'dispatched'` in `github-dispatch-adapter.ts`
  - Full-payload Notion approval revalidator (`src/lib/studio/notion-revalidator.ts`) checking `Title`, `Markdown`, `Slug`/`Canonical`, `Due`, ordered `Media`, and SHA-256 `approvalHash`
  - Neon job repository (`FOR UPDATE SKIP LOCKED` atomic claim + expired `claimed` lease recovery, separate `reconcileInterruptedPublishingJobs`, single-CTE atomic `persistJobOutcome` with lease ownership enforcement, `createPublicationJob`, `rescheduleJob`, `cancelJob`, full `destinationAccountId` and ordered `mediaBindings` round-tripping): `src/lib/studio/job-repo.ts`
  - Scheduled worker orchestrator (with authoritative Notion revalidation hook, no AI dependency): `src/lib/studio/scheduled-worker.ts`
  - Consolidated ZIP exporter: `src/lib/studio/zip.ts` re-exports canonical DEFLATE `src/lib/studio/zip-writer.ts`
  - GitHub Actions publish workflow: `.github/workflows/publish.yml` conditions updated for `schedule` and `workflow_dispatch` (`schedule:` stays disabled until authorized)
  - Approval-bound job orchestrator (due-time & retry-time enforcement, ordered media hash binding, `'dry-run'` separated from `'published'`, atomic lease, global pause switch, ambiguous reconciliation, bounded retries/backoff, UTC storage / `Asia/Kolkata` display): `src/lib/studio/orchestrator.ts`
  - Capabilities API (Studio-auth protected): `GET /api/studio/orchestrator/capabilities/`
  - All production external publishing remains **disabled by default (`dryRun: true`)**.

## Remaining Work Before Unattended Publishing
- Live staging verification against real Notion, Neon Postgres (applying `002_studio_job_hardening.sql`), and Cloudflare Worker + R2 bucket bindings.
- Cloudflare `scheduled()` cron entrypoint wiring calling `runScheduledPublishingCycle` + live website deploy trigger.
- Integrated screenshot/image upload directly inside the content editor with R2 binding and automatic Notion Media Library registration.
- Social publishing adapters remain intentionally disabled until the website workflow is proven end to end in staging.

## Local Usage
Run `npm run dev:preview` and open:
- Public site: `http://127.0.0.1:4321/`
- Studio login: `http://127.0.0.1:4321/studio/login/`
- Refresh git commit counts: `npm run sync:git`

## Production Deployment Checklist (Requires Explicit Authorization)
1. Run `neon/dailydeploy.sql` and `neon/studio.sql` as database owner in Neon Postgres; configure least-privilege `dailydeploy_app` password.
2. Configure Cloudflare Access on `/studio/*` and `/api/studio/*`.
3. Set server-side secrets:
   - `DAILYDEPLOY_DATABASE_URL` (or `DATABASE_URL`)
   - `STUDIO_CREDENTIAL_KEY` (32+ char master secret for AES-256-GCM)
   - `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `STUDIO_ADMIN_EMAIL`, `STUDIO_ALLOWED_HOSTS`
   - `NOTION_TOKEN`, `NOTION_PARENT_PAGE_ID` (or `NOTION_PUBLICATIONS_DB_ID`), `ALLOWED_MEDIA_HOSTS`, `SITE_URL`
4. Keep `DAILYDEPLOY_ANALYTICS_ENABLED` / `DAILYDEPLOY_FEEDBACK_ENABLED` feature flags available for instant rollback.
5. Never set `STUDIO_LOCAL_DEV=true` or `DAILY_DEPLOY_PREVIEW=true` in production.
6. Do **not** activate live social media publishing workers without separate explicit authorization and verified OAuth/API credentials.
