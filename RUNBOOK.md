# RUNBOOK.md — Daily Deploy Operations & Local Preview

## 1. Developer Commands

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Normal local development (`http://127.0.0.1:4321/`) using published + baseline content |
| `npm run dev:preview` | Private localhost-only Notion preview (`http://127.0.0.1:4321/preview/`) with auto-sync on startup and live refresh |
| `npm run preview:sync` | Force-refresh `.preview-cache/` from Notion and print full diagnostic JSON |
| `npm run preview:diagnostics` | Print cached diagnostic report (uses 60s bounded TTL cache if fresh) |
| `npm run sync:dry` | Production gate dry-run against Notion (or fixtures if Notion is unconfigured) |
| `npm run sync:fixtures` | Offline dry-run against mock fixtures |
| `npm run build` | Production static build to `./dist/` (excludes all preview routes and drafts) |
| `npm test` | Run all `node:test` automated suites |
| `npm run verify-deploy` | Verify `./dist/` routes, preview exclusion, and zero secret leaks |

## 2. How Private Local Preview Works
- Credentials resolve in order: `process.env` → `.env` → local Windows DPAPI vault (`%LOCALAPPDATA%\DeveloperIntelligence\notion.dpapi`, local non-CI only; tries `pwsh.exe` then `powershell.exe` with `windowsHide: true`).
- Vault, decryption, malformed-env, and Notion API `401`/`403` errors are surfaced explicitly in diagnostics without printing or exposing tokens.
- If `NOTION_PUBLICATIONS_DB_ID` is unset, `discoverPublicationsDbId()` resolves the `Daily Deploy Publications` database under `NOTION_PARENT_PAGE_ID`.
- `npm run dev:preview` resolves `astro` via `astro/package.json`, syncs `.preview-cache/`, binds strictly to `127.0.0.1`, hides `synthetic: true` entries by default, and displays editorial status, validation warnings, and media placeholders for un-cleared/private assets.
- Use the **Refresh from Notion** button on `/preview/` (calls `POST /__preview/refresh` on localhost) to pull Notion updates without restarting `astro dev`.

## 3. Production Safety Guarantees
- `DAILY_DEPLOY_PREVIEW=true` during `NODE_ENV=production` causes `astro build` to **fail immediately**.
- `src/pages/preview/[...slug].astro` returns `[]` in `import.meta.env.PROD`, ensuring `dist/preview/` is never generated and drafts never appear in `/rss.xml`, `/sitemap.xml`, or public pages.
- Preview never mutates Notion `Status`, `Public Approval`, or `Approved Revision`.


---

## Neon Postgres Analytics, Feedback & Git Activity Ops

### 1. Database Setup (`neon/dailydeploy.sql`)
- Analytics and feedback use **Neon Postgres** in a dedicated `dailydeploy` schema and least-privilege `dailydeploy_app` role (separate from the sibling `portfolio` schema and role).
- Run `neon/dailydeploy.sql` once as the Neon database owner, set a strong password for `dailydeploy_app`, and store the connection string as a server-side secret:
  - `DAILYDEPLOY_DATABASE_URL` (preferred) or `DATABASE_URL`
- Never commit connection strings or expose them to `src/pages/` client bundles.
- For existing installations created from earlier `neon/studio.sql`, apply `neon/migrations/002_studio_job_hardening.sql` to add `destination_account_id`, `'social-post'`, `'dry-run'`, `schema_migrations`, and `publication_jobs_lease_idx`.
- Job persistence uses single-statement Postgres CTEs (`src/lib/studio/job-repo.ts`) rather than sequential HTTP `batch()` calls, so job state, receipts, and audit rows commit or roll back atomically over Neon's stateless HTTP SQL endpoint.
- Crashed `claimed` jobs recover automatically on lease expiration; crashed `publishing` jobs are moved to `reconciling` by `reconcileInterruptedPublishingJobs()` to prevent duplicate external posts.

### 2. Independent Feature Flags / Rollback Switches
Set in Cloudflare runtime environment variables to disable immediately without a rebuild:
- `DAILYDEPLOY_ANALYTICS_ENABLED=false` — stops event writes (`204`) and returns `{ available: false }` from `/api/visitors/report`.
- `DAILYDEPLOY_FEEDBACK_ENABLED=false` — returns `503` from `/api/feedback`.

All public reading routes remain 100% functional when Neon Postgres is unconfigured or disabled.

### 3. Daily Git Commit Activity Sync
Run read-only commit aggregation across sibling repositories into `data/activity/git-commits.json`:
```powershell
npm run sync:git
```
This captures `--no-merges` commit dates only (no commit messages, emails, or source contents). Rebuild (`npm run build`) to publish updated counts on the homepage, `/journal/`, and `/activity/`.
