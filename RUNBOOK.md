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
