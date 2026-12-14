# TEST_REPORT.md — Verification & Test Results

**Date**: 2026-12-14  
**Node**: v26.13.0 | **Astro**: 7.5.1 | **Adapter**: `@astrojs/cloudflare` 15.0.0

## 1. Automated Test Suite (`npm test`)
Executed `node --test tests/*.test.mjs`:
- **Total**: 38 tests | **Passed**: 38 | **Failed**: 0 | **Duration**: 1736.9ms
- `tests/studio-phase-d.test.mjs` (4 tests): Website approval readiness gate (rejects synthetic/unscheduled), explicit revision approval (`Public Approval`, `Approved Revision`, `Available to Deploy`), `Archived` unpublish flow, and CSV formula injection neutralization (`=`, `+`, `-`, `@`).
- `tests/studio-phase-c.test.mjs` (4 tests), `tests/studio-writeback.test.mjs` (3 tests), `tests/studio-auth.test.mjs` (4 tests), `tests/contract.test.mjs` (7 tests), `tests/credentials.test.mjs` (5 tests), `tests/notion-client.test.mjs` (3 tests), `tests/preview.test.mjs` (2 tests), `tests/sanitizer.test.mjs` (4 tests), `tests/manifest-sync.test.mjs` (1 test), `tests/build-output.test.mjs` (1 test).

## 2. Hybrid Build & Secret Isolation (`npm run build` + `npm run verify-deploy`)
- Built **19 static public routes** + Cloudflare Worker server bundle in **5.35s**.
- `verify-deployment.mjs` verified **26 public files** and **87 server files** with **0 secret leaks** and **0 preview artifacts** in public assets.
