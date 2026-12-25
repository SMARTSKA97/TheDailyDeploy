# CONFIGURATION_CHECKLIST.md — Daily Deploy & Studio

**Updated**: 2026-12-26  
**Latest Verified Local Suite**: `91/91` unit/mocked-integration tests passed | `npm run build` (`5.73s`) | `verify-deploy` passed (`105` public + `86` server files, `0` secret leaks).

> **Honest Status Boundary**: Production crons, live social posting, and unattended deployments remain **disabled by default**. Live runtime verification against real Notion, Neon Postgres, Cloudflare R2/Workers, and external social APIs has **not** been executed in this environment.

---

## 1. Status Separation

### Code-Complete & Unit/Mock-Tested
- Public website + `/deployment-manifest.json` verification manifest
- Contract v1.0.0 Notion creation (UUID `Stable ID`, DB-specific payloads, no fallback routing, parent DB discovery, companion `Content Calendar` linking, idempotency, read-back verification, `?kind=` editor redirects)
- Durable job repository (migrations `002` & `003`, single-CTE atomic persistence, expired `claimed` lease recovery, separate `reconciling` transition for interrupted `publishing`, pre-call `markJobPublishing()` lock, `dispatched`/`deploying`/`verifying` lifecycle, `retryFailedJob()`, `cancelJob()`)
- Account-backed adapter resolver (`src/lib/studio/adapter-resolver.ts`) with server-side AES-256-GCM decryption, global + per-account + token-expiry gates, and manual-queue preservation (`instagram`, `hashnode`, `reddit`)
- Gated platform adapters: GitHub Actions website dispatch (`dry-run` / `staging` / `production` + correlation inputs), LinkedIn, DEV Community, Facebook Page, X
- Authoritative Notion revalidation (`Title`, `Markdown`, `Slug`/`Canonical`, non-removed `Due`, ordered `Media` IDs, live `Media Library` `Cleared` status, SHA-256 `approvalHash`)
- Automatic manifest-based deployment verification inside `runScheduledPublishingCycle()`
- Studio UI: `/studio/publishing/` (Publishing Centre), `/studio/readiness/` (Readiness Dashboard), `/studio/accounts/` (Connected Accounts), `/studio/editor/[id]/` (autosave, media persistence, cover + reorder, screenshot upload + Notion registration, scheduling)
- AI Editorial Review export & safe import (`POST /api/studio/export/ai-review-import/`)
- Operational failure alerting helper (`src/lib/studio/notifications.ts`)

### Requires Manual Configuration / Live Verification
- Applying Neon Postgres migrations (`002`, `003`)
- Binding Cloudflare R2 (`STUDIO_MEDIA_BUCKET`) and setting Worker secrets
- Configuring Cloudflare Access policies on `/studio/*` and `/api/studio/*`
- Setting GitHub Actions secrets and variables
- Running a real staging rehearsal (create → attach 2 screenshots → save/reload → approve → enqueue → dispatch → auto-verify → repeat for zero duplicates)
- Creating real social OAuth apps and storing encrypted tokens in `dailydeploy.platform_accounts`

---

## 2. Neon Postgres Migrations (Run in Order as DB Owner)
1. `neon/dailydeploy.sql` *(public analytics & feedback schema)*
2. `neon/studio.sql` *(Studio tables, settings, jobs, receipts, accounts, audit log)*
3. `neon/migrations/002_studio_job_hardening.sql` *(adds `destination_account_id`, `'social-post'`, `'dry-run'`, `schema_migrations`, lease index)*
4. `neon/migrations/003_publishing_lifecycle.sql` *(adds `'dispatched'`, `'deploying'`, `'verifying'`, `workflow_run_id`, `external_ref`, `verified_url`)*

Use the least-privilege `dailydeploy_app` role connection string for `DAILYDEPLOY_DATABASE_URL`.

---

## 3. Cloudflare Studio App (`wrangler.jsonc`)
- **R2 Binding**: `STUDIO_MEDIA_BUCKET`
- **Cloudflare Access**: Protect `/studio/*` and `/api/studio/*` (default-deny)
- **Secrets / Env**:
  - `DAILYDEPLOY_DATABASE_URL`
  - `STUDIO_CREDENTIAL_KEY` *(32+ random characters for AES-256-GCM)*
  - `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `STUDIO_ADMIN_EMAIL`, `STUDIO_ALLOWED_HOSTS`
  - `NOTION_TOKEN`, `NOTION_PARENT_PAGE_ID` *(or explicit `NOTION_*_DB_ID` vars)*
  - `GITHUB_REPO`, `GITHUB_DISPATCH_TOKEN`
  - `SITE_URL` *(HTTPS origin)*, `ALLOWED_MEDIA_HOSTS`
  - **Safety gates (keep unset/`false` until verified)**: `ENABLE_STAGING_DEPLOY`, `ENABLE_PRODUCTION_DEPLOY`, `ENABLE_SOCIAL_PUBLISHING`
  - **Never set in production**: `STUDIO_LOCAL_DEV=true`, `DAILY_DEPLOY_PREVIEW=true`

---

## 4. Cloudflare Scheduled Publisher Worker (`wrangler.publisher.jsonc`)
- **Secrets**: `DAILYDEPLOY_DATABASE_URL`, `STUDIO_CREDENTIAL_KEY`, `NOTION_TOKEN`, `NOTION_PARENT_PAGE_ID` (or `NOTION_PUBLICATIONS_DB_ID`), `GITHUB_REPO`, `GITHUB_DISPATCH_TOKEN`, `SITE_URL`
- **Optional Alerting**: `ALERT_WEBHOOK_URL` **or** `RESEND_API_KEY` + `ALERT_EMAIL_TO` (+ `ALERT_EMAIL_FROM`)
- **Mode Flags**: `DEPLOY_TARGET` (`dry-run` | `staging` | `production`), `ENABLE_STAGING_DEPLOY`, `ENABLE_PRODUCTION_DEPLOY`, `ENABLE_SOCIAL_PUBLISHING`
- **Cron**: `"triggers": { "crons": [] }` by default. Set `["*/15 * * * *"]` **only** after staging rehearsal passes (keep GitHub `schedule:` disabled so only one scheduler runs).

---

## 5. GitHub Actions (`.github/workflows/publish.yml`)
- **Production Secrets**: `NOTION_TOKEN`, `NOTION_PUBLICATIONS_DB_ID`, `NOTION_PARENT_PAGE_ID` (optional), `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
- **Staging Secrets (isolated)**: `CLOUDFLARE_STAGING_API_TOKEN` *(falls back to `CLOUDFLARE_API_TOKEN` only if unset)*
- **Production Variables**: `SITE_URL`, `ALLOWED_MEDIA_HOSTS`, `ENABLE_PRODUCTION_DEPLOY`
- **Staging Variables (isolated)**: `STAGING_SITE_URL`, `STAGING_ALLOWED_MEDIA_HOSTS`, `CLOUDFLARE_STAGING_CONFIG` *(optional wrangler config path)*, `ENABLE_STAGING_DEPLOY`
- **Per-Account Social Live Gate**: In `dailydeploy.platform_accounts`, live publishing requires **both** global `ENABLE_SOCIAL_PUBLISHING=true` **and** per-account `capabilities.liveEnabled === true` (disabled by default on every account).

---

## 6. Activation Order (Staging → Production)
1. Apply Neon migrations `002` + `003`.
2. Configure Cloudflare Studio secrets, `STUDIO_MEDIA_BUCKET` R2 binding, and Cloudflare Access.
3. Open `/studio/readiness/` and confirm zero missing core config keys.
4. Run a manual `workflow_dispatch` with `dry_run: true`, then rehearse with `target: 'staging'` and `ENABLE_STAGING_DEPLOY: 'true'` while keeping `ENABLE_PRODUCTION_DEPLOY` disabled.
5. Verify one controlled website publish end to end (including automatic `/deployment-manifest.json` verification and zero duplicates on rerun).
6. Only then enable `ENABLE_PRODUCTION_DEPLOY="true"` and set `triggers.crons`.
7. Add social OAuth credentials into `dailydeploy.platform_accounts` (encrypted with `STUDIO_CREDENTIAL_KEY`) and enable `ENABLE_SOCIAL_PUBLISHING="true"` only when ready.
