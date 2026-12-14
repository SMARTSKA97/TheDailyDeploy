# DECISIONS.md — Architectural Decisions

## ADR-001: Retain Astro 6 (Reject Angular Migration)
- **Context**: Evaluate whether to retain Astro or migrate to Angular.
- **Decision**: Retain **Astro 6.4.7**.
- **Rationale**: Daily Deploy is a content-focused developer portfolio and engineering journal. Astro generates pure static HTML with zero client-side JavaScript by default, supports build-time RSS/sitemap generation, and avoids the bundle size and hydration overhead of an Angular SPA.

## ADR-002: Pure Static Output (`output: 'static'`) for Cloudflare Static Assets
- **Context**: The starter had `@astrojs/cloudflare` with `SESSION` KV and `main` worker entrypoint, which spun up `workerd` during builds and introduced unnecessary server-side state.
- **Decision**: Set `output: 'static'` in `astro.config.mjs` and configure `wrangler.jsonc` with `"assets": { "directory": "./dist", "not_found_handling": "404-page" }`.
- **Rationale**: Eliminates unnecessary backend services, KV bindings, and server attack surface while keeping Cloudflare deployment trivial and fast.

## ADR-003: Modular Content-Provider Abstraction (`ContentProvider`)
- **Context**: Website needs to render rich portfolio/journal content immediately using mock data while seamlessly integrating Notion-synced `public.schema.json` publications.
- **Decision**: Separate presentation components from data retrieval via `src/lib/content/provider.ts`, backed by `PublishedContentProvider` (reading `data/publications/`) and `MockContentProvider` (portfolio/baseline data, gated by environment).
- **Rationale**: UI components never import Notion SDKs or raw mock fixtures directly.

## ADR-004: Zero-Dependency Node Test Runner & Ajv Draft-07 Validation
- **Context**: Need strict contract validation per `INTEGRATION_CONTRACT.md` v1.0.0 and automated tests without bloated dependencies.
- **Decision**: Use `ajv` + `ajv-formats` for JSON Schema draft-07 validation, `marked` for CommonMark rendering, and Node's built-in `node:test` + `node:assert/strict` for testing.
- **Rationale**: Keeps `node_modules` lean and ensures `scripts/` and `tests/` run natively on Node >=22.12.0.
