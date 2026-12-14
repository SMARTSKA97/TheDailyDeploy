# REMEDIATION_BACKLOG.md

| Priority | Item | Status | Notes |
| :--- | :--- | :--- | :--- |
| P1 (Manual) | Provision `NOTION_TOKEN`, `NOTION_PUBLICATIONS_DB_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `SITE_URL` | Open | Required in GitHub Secrets/Vars before live sync/deploy |
| P1 (Manual) | Run live browser QA with Chrome remote debugging enabled and capture desktop/mobile screenshots | Open | Blocked in current environment (`DevToolsActivePort` missing) |
| P2 (Optional) | Remove unused `@astrojs/cloudflare` package from `package.json` | Open | `astro.config.mjs` uses pure `output: 'static'`; `wrangler` handles static asset deploy |
| P2 (Optional) | Replace mock portfolio projects/articles/changelog in `src/lib/content/mock-provider.ts` with real author content or future Notion/CMS feeds | Open | Currently clearly labeled `isSyntheticMock: true` for Phase 1 |
| P3 (Manual) | Enable `schedule:` cron in `.github/workflows/publish.yml` | Deferred | Intentionally disabled until explicit production authorization |
