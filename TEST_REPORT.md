# TEST_REPORT.md — Verification & Test Results

**Date**: 2026-12-15  
**Node**: v26.13.0 | **Astro**: 7.5.1 | **Adapter**: `@astrojs/cloudflare` 15.0.0

## 1. Automated Test Suite (`npm test`)
Executed `node --test tests/*.test.mjs`:
- **Total**: 53 tests | **Passed**: 53 | **Failed**: 0 | **Duration**: 1783.2ms
- `tests/studio-phase4.test.mjs` (2 tests): Expiring Notion signed URL staleness detection (`isExpiringUrlStale`) and automatic refresh + byte streaming without exposing signed S3 URLs (`fetchNotionPageAttachment`).
- All existing contract, credential, Notion client, preview, sanitizer, manifest, Studio auth, write-back, Phase C, and Phase D suites passed.

## 2. Live Phase 4 Notion & Studio Verification (Read-Only)
- **Live Notion Counts**: `168` Engineering Stories, `147` Unused Candidates, `69` Content Calendar drafts (`Daily Deploy`: 21, `LinkedIn`: 21, `X`: 21, `Facebook`: 3, `DEV Community`: 3), `21` Daily Deploy Publications, `9` Media Library rows, `13` Projects, `297` Journal entries.
- **Private Notion Attachment Authorization & Streaming (`dev-preview` on port 4335)**:
  - Unauthenticated `GET /api/studio/media/notion-file/<pageId>/` → `HTTP 401`
  - Authenticated `GET /api/studio/media/notion-file/<pageId>/` → **6/6** uploaded `Private PNG` Notion attachments streamed `HTTP 200` (`image/png`).
  - Authenticated `GET /studio/backlog/` (`hasUnusedFilter=True`) & `GET /studio/reports/` (`hasReports=True`) → `HTTP 200`.

## 3. Build & Secret Isolation (`npm run build` + `npm run verify-deploy`)
- Built static public routes + Cloudflare Worker server bundle cleanly.
- `verify-deployment.mjs` verified **54 public files** and **53 server files** with **0 secret leaks** and **0 preview artifacts** in public assets.
