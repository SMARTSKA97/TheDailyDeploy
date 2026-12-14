# Daily Deploy

Public developer portfolio, engineering journal, and automated publishing frontend for **Daily Deploy**. Built with **Astro 6** (`output: 'static'`) for Cloudflare Static Assets and integrated with the Developer Intelligence **Integration Contract v1.0.0**.

## Features
- **Portfolio & Architecture**: Homepage, featured projects, project directory with search & technology filters, system architecture breakdowns, and public roadmaps (`/projects/`, `/roadmap/`).
- **Engineering Journal & Articles**: Chronological journal timeline, GitHub-style development activity heatmap, technical articles with reading time & related articles, and changelog (`/journal/`, `/articles/`, `/changelog/`).
- **About & Feeds**: Experience, skills, static resume download (`/resume.txt`), `/rss.xml`, `/sitemap.xml`, Open Graph metadata, and Light/Dark theme toggle.
- **Contract v1.0.0 Publishing Pipeline**: Ajv draft-07 schema validation, cross-field & UTC clock gates, HTML/Markdown sanitization, durable media mirroring, and persistent incremental manifests (`data/publications/`).

## Commands
| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start local Astro dev server (`http://127.0.0.1:4321/`) |
| `npm run dev:preview` | Start localhost private Notion preview (`/preview/`) with live refresh |
| `npm run preview:sync` | Refresh `.preview-cache/` from Notion and print diagnostics |
| `npm run build` | Build static site to `./dist/` (excludes preview routes & drafts) |
| `npm test` | Run automated `node:test` suite |
| `npm run sync:fixtures` | Dry-run publishing pipeline with offline mock fixtures |
| `npm run sync:dry` | Dry-run publishing pipeline (Notion if configured, else fixtures) |
| `npm run verify-deploy` | Verify `./dist/` routes, preview exclusion, and scan for secret leaks |

## Documentation
- [RUNBOOK.md](./RUNBOOK.md) — Local preview, Notion sync, and operational commands
- [AGENTS.md](./AGENTS.md) — Agent rules and architecture overview
- [INTEGRATION_CONTRACT.md](./INTEGRATION_CONTRACT.md) — Shared v1.0.0 publication contract
- [PLANS.md](./PLANS.md) / [PROGRESS.md](./PROGRESS.md) — Implementation plan and status
- [DECISIONS.md](./DECISIONS.md) — Architectural decision records
- [SECURITY.md](./SECURITY.md) — Security controls and threat model
- [TEST_REPORT.md](./TEST_REPORT.md) — Verified test and build results
- [HANDOVER.md](./HANDOVER.md) / [BLOCKERS.md](./BLOCKERS.md) — Deployment requirements and open blockers
