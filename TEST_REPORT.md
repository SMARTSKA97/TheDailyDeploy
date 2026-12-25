# TEST_REPORT.md — Verification & Test Results

**Date**: 2026-12-25  
**Base Commit**: `cc3da36`  
**Adapter**: `@astrojs/cloudflare`

## 1. Automated Test Suite (`npm test`)
Executed `node --test tests/*.test.mjs`:
- **Total**: 80 tests | **Passed**: 80 | **Failed**: 0 | **Duration**: `3426.9837ms`
- New/updated `tests/stabilization-milestone.test.mjs` (11 tests):
  - `github-dispatch-adapter` returns `outcome: 'dispatched'` (never `'published'`)
  - `markJobPublishing` pre-call lease-owned lock & `recordVerifiedWebsitePublication` verified receipt CTE
  - Full-payload `revalidateJobAgainstNotion` catching direct Notion `Markdown` edits, `Revision` drift, `Due`, `Slug`, ordered `Media`, and `approvalHash` parity
  - RFC-4122 UUID `Stable ID` generation and `?kind=` editor redirect URLs
  - Strictly database-specific Notion payloads matching `contract/databases.json` (`Notes` + `Backlog` for journals; no unsupported fields for stories/calendar)
  - Refusal to fall back to `NOTION_PUBLICATIONS_DB_ID` when journal/story DB is missing
  - `NOTION_PARENT_PAGE_ID` DB discovery, companion `Content Calendar` `Entry` linking, `GET /pages/{id}` read-back verification, and `idempotencyKey` deduplication
  - `job-repo.ts` expired `claimed` lease recovery, separate `reconciling` transition for interrupted `publishing` jobs, `destinationAccountId` + ordered `mediaBindings` preservation, single-CTE atomic lease-guarded `persistJobOutcome` (returns `conflict: true` on lost lease), and synthetic rejection in `createPublicationJob`
  - `runScheduledPublishingCycle` dry-run execution (18-param CTE binding) and authoritative Notion revalidation blocking
  - `zip.ts` consolidated re-export of canonical DEFLATE `zip-writer.ts`
  - `revalidateJobAgainstNotion` live Notion property gate (synthetic, approval, revision drift, status)
  - `registerMediaAssetInNotion` creating `Private` `Media Library` rows with UUID `Stable ID`

## 2. Build & Secret Isolation (`npm run build` + `npm run verify-deploy`)
- `npm run build` (`ASTRO_TELEMETRY_DISABLED=1`): Built cleanly in `9.23s` (`prebuild` generated `src/lib/publishing/generated-validators.mjs`; all static routes prerendered).
- `npm run verify-deploy`: **Passed** (`104` public files + `79` server files checked, `0` secret leaks).

## 3. Verification Boundaries (Honest Status)
- **Live Verified (this turn)**: Not executed against live Notion, Neon Postgres, or Cloudflare R2/Workers environments.
- **Not Activated**: Scheduled GitHub Actions publishing (`schedule:` remains commented out) and live social publishing adapters remain disabled.
