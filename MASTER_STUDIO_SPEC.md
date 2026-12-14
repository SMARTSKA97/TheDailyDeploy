# MASTER_STUDIO_SPEC.md — Daily Deploy Studio

Saved specification for **Daily Deploy Studio**: Private Editorial and Developer Intelligence Platform.

## Summary of Scope & Phases
- **Mission**: Extend Daily Deploy (Astro) into a complete public developer portfolio and private content management studio backed by Notion (7 interconnected databases: `Projects`, `Development Journal`, `Engineering Stories`, `Content Calendar`, `Daily Deploy Publications`, `Media Library`, `Analytics`) and Integration Contract v1.0.0.
- **Architecture**: Static generation for public routes; authenticated on-demand SSR + API endpoints for private `/studio/*` and `/api/studio/*` routes; strict separation of public and private data paths; modular `StudioAuthProvider` boundary (Cloudflare Access + future LifeOS SSO + localhost-only dev session).
- **Phase A** (Current): Audit, credential & preview fixes, authentication architecture, secure admin shell (`StudioLayout`), 7-database live Notion reader, and read-only Dashboard + core Studio views.
- **Phase B**: Content calendar (daily/weekly/monthly + drag-and-drop), story details, independent platform editors, Notion write-back with conflict detection & read-back verification.
- **Phase C**: Media Studio (upload, crop/resize, SVG sanitization, ZIP packages, clearance), exact Daily Deploy article preview (desktop/tablet/mobile, light/dark), platform publishing assistant, Weekly Review Mode.
- **Phase D**: Website deployment controls, publication confirmation, historical backlog, analytics & automation reports.
- **Phase E**: Performance, accessibility, security verification, E2E tests, mobile optimization, production deployment preparation.

## Non-Negotiable Constraints
1. Preserve Integration Contract v1.0.0 and all public publishing safety guarantees.
2. Treat `../DeveloperIntelligence` as strictly read-only.
3. Never expose `NOTION_TOKEN`, private editorial notes, raw evidence, or drafts to public routes, RSS, sitemap, or `dist/`.
4. Never copy plaintext credentials into OneDrive-synchronized workspace files.
5. Default-deny auth, CSRF protection, `Cache-Control: no-store, private` on all private routes.
6. Implement in bounded phases with persistent checkpoints (`PLANS.md`, `PROGRESS.md`, `DECISIONS.md`, `HANDOVER.md`, `TEST_REPORT.md`).
