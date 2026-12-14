# PROGRESS.md — Daily Deploy & Studio

## Current Status: Studio Phases A–E Complete (Ready for Pre-Deploy Review)

### Completed Milestones
- **Public Portfolio & Contract v1.0.0 Consumer**: Static Astro 7.5.1 site (19 prerendered routes), Ajv draft-07 gate, sanitizer, durable media sync, persistent manifest, and CI/CD workflows.
- **Studio Phase A**: Cloudflare Access + localhost dev auth, CSRF/host middleware, 7-database live Notion reader, Dashboard, and core Studio views.
- **Studio Phase B**: Notion write-back (`409 Conflict` + revision bump + approval invalidation + read-back verification), Weekly/List Content Calendar with drag-and-drop, bulk reschedule, `.ics` export, Story Detail, Independent Platform Variant Editor.
- **Studio Phase C**: Media Studio (magic-byte check, SVG sanitization, SHA-256 deduplication, private proxy, clearance gate), Exact Daily Deploy Article Preview (Desktop/Tablet/Mobile + SEO/OG preview), Platform Publishing Assistant (X thread splitting, copy, manual schedule confirm), Guided Weekly Review Mode.
- **Studio Phase D & E**:
  - Website Deployment Controls (`/studio/publications/` + `POST /api/studio/publications/approve/`): Explicit revision approval (`Public Approval = true`, `Approved Revision = Revision`, `Status = Available to Deploy`), archival/unpublishing, and manifest history + live URLs.
  - Historical Content & Backlog (`/studio/backlog/`): Project-specific episode numbering (`#1`, `#2`, ...), search, project/status filtering, and `/` keyboard shortcut.
  - Analytics & Exports (`/studio/analytics/`, `GET /api/studio/analytics/export/`, `GET /api/studio/export/weekly-package/`): Formula-safe CSV export (`toSafeCsvCell`) and weekly JSON publishing package export.
