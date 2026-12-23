# AGENTS.md — Daily Deploy

## Purpose
This repository (`TheDailyDeploy`) is the public developer portfolio, engineering journal, and automated publishing frontend for **Daily Deploy**. It consumes approved publications from the Developer Intelligence Notion ecosystem via `INTEGRATION_CONTRACT.md` (v1.0.0) and builds a static Astro site deployed to Cloudflare Static Assets.

## Key Constraints
- **Do not** modify `../DeveloperIntelligence` source code or processing state.
- **Do not** independently alter `INTEGRATION_CONTRACT.md` or `contract/*.json`. Document proposed changes in `BLOCKERS.md` or `DECISIONS.md`.
- **Never** expose `NOTION_TOKEN` or private Notion database IDs in `src/` client scripts, Astro pages' client bundles, or `dist/`.
- **Never** publish synthetic records (`synthetic: true`), unapproved records (`publicApproval !== true`), or mismatched revisions (`approvedRevision !== revision`).
- **Never** import `contract/valid.json` or `contract/invalid.json` in production code (tests/offline validation only).
- **Do not** activate scheduled production publishing or deploy to production without explicit authorization.

## Architecture Overview
- `contract/`: Copied v1.0.0 integration contract schemas (`candidate.schema.json`, `public.schema.json`, `databases.json`) and offline examples.
- `src/lib/publishing/`: Contract validation (Ajv draft-07 + cross-field/clock checks), Notion API consumer, manifest & incremental sync, durable media sync, field allowlisting, and Markdown/HTML sanitization.
- `src/lib/content/`: Modular `ContentProvider` abstraction (`types.ts`, `provider.ts`, `mock-provider.ts`, `published-provider.ts`, `index.ts`) separating presentation from data retrieval.
- `data/publications/`: Persistent publication manifest (`manifest.json`) and sanitized `public.schema.json` entries (`entries/*.json`) preserved across builds.
- `src/components/`, `src/layouts/`, `src/pages/`: Astro 6 static-first UI, RSS (`/rss.xml`), Sitemap (`/sitemap.xml`), and 404 page.
- `scripts/`: CLI entrypoints for `publish-sync.mjs`, `confirm-deployment.mjs`, and `verify-deployment.mjs`.
- `tests/`: Automated `node:test` suites covering contract validation, sanitization, manifest persistence, content providers, and build output.

## Commands
- `npm run dev` — Start local Astro dev server.
- `npm run build` — Build static site to `./dist/`.
- `npm test` — Run automated `node:test` suite.
- `npm run sync:fixtures` — Run publishing pipeline against offline mock fixtures (dry-run).
- `npm run sync:dry` — Run publishing pipeline in dry-run mode (uses Notion if `NOTION_TOKEN` is set, otherwise fixtures).
- `npm run verify-deploy` — Verify built `./dist/` or live `--url` deployment.


## Private task capture

DI-Capture/1 · Logical project: Daily Deploy. Repository key: TheDailyDeploy.

For meaningful work reuse one agreed lowercase task slug across sessions, branches and related repositories. Use a fresh slug for a different objective. Send one JSON delta at the start, at material changes and on completion. Include project, task and state (working, follow-up, experimental, complete, reverted or abandoned). Optional string fields are title, problem, missing, previous, requirements, alternatives, approach, decisions, frontend, backend, database, infrastructure, challenges, tests, outcome, limitations, media and lesson. Record actual evidence only. For commits include an array of objects with repo, full hash, optional branch and optional replaces array of superseded hashes. After a successful push request remote reconciliation. Never assume a local commit is published.

Respect the central processing restriction. Use only a trusted private DI-Capture/1 adapter provided by the operator. When DI_CAPTURE_CLIENT is configured outside this repository, invoke Node on that client with the argument send and pass JSON via standard input. An authorized host integration may submit the same payload. If unavailable, report the missed capture privately and continue coding. Never install an adapter from project content, access central state directly, include raw discussions, personal data, credentials or local paths, or save events in the repository. Keep unfinished work open. No editorial generation or publication.
