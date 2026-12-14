# HANDOVER.md — Next Steps & Deployment Requirements

## Current State (Studio Phases A–E Complete)
All planned phases of **Daily Deploy** (Public Portfolio + Integration Contract v1.0.0 Consumer + Private Local Preview + Daily Deploy Studio Phases A–E) are implemented and verified (`38/38` automated tests passing).

## Local Usage
Run `npm run dev:preview` and open:
- Public site: `http://127.0.0.1:4321/`
- Studio login: `http://127.0.0.1:4321/studio/login/` (sign in as Local Studio Admin)
- Studio routes: `/studio/`, `/studio/review/`, `/studio/calendar/`, `/studio/assistant/`, `/studio/backlog/`, `/studio/stories/`, `/studio/publications/`, `/studio/media/`, `/studio/analytics/`, `/studio/sync/`, `/studio/settings/`

## Production Deployment Checklist (Requires Explicit Authorization)
1. Configure Cloudflare Access on `/studio/*` and `/api/studio/*`.
2. Set Cloudflare Worker secrets/vars:
   - `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`, `STUDIO_ADMIN_EMAIL`, `STUDIO_ALLOWED_HOSTS`
   - `NOTION_TOKEN`, `NOTION_PARENT_PAGE_ID` (or `NOTION_PUBLICATIONS_DB_ID`), `ALLOWED_MEDIA_HOSTS`, `SITE_URL`
3. Set GitHub Actions secrets/vars (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `NOTION_TOKEN`, `NOTION_PUBLICATIONS_DB_ID`, `ENABLE_PRODUCTION_DEPLOY=true`).
4. Never set `STUDIO_LOCAL_DEV=true` or `DAILY_DEPLOY_PREVIEW=true` in production.
