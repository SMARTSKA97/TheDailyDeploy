# SECURITY.md — Security Controls & Threat Model

## Credential Isolation
- `NOTION_TOKEN` and Notion database IDs (`NOTION_PUBLICATIONS_DB_ID`, `NOTION_CONTENT_CALENDAR_DB_ID`, `NOTION_MEDIA_LIBRARY_DB_ID`) are read **only** in build/CI Node scripts (`scripts/*.mjs` / `src/lib/publishing/`).
- Astro client bundles and `dist/` static output never reference `NOTION_TOKEN` or private database IDs.
- Least-privilege Notion integration: only `Daily Deploy Publications`, `Content Calendar`, and `Media Library` are queried; private `Projects`, `Development Journal`, `Engineering Stories`, and `Analytics` databases are not queried by the publisher.

## Contract Gate Enforcement (v1.0.0)
Every candidate must pass **all** checks before claiming or publishing:
1. `candidate.schema.json` (JSON Schema draft-07 with `ajv-formats`).
2. `version === "1.0.0"`.
3. `platform === "Daily Deploy"`.
4. `status === "Available to Deploy"`.
5. `publicApproval === true`.
6. `synthetic === false` (never publish synthetic test records).
7. `approvedRevision === revision` (prevents stale approval after edits).
8. `dueAt <= now` (UTC instant comparison; RFC3339 with explicit offset).
9. Recheck immediately before transitioning `Available to Deploy -> Deploying`.

## Public Field Allowlisting & Sanitization
- Before persisting or rendering, records are projected to the **exact 8 keys** of `public.schema.json` (`version`, `id`, `revision`, `slug`, `title`, `markdown`, `developedAt`, `media`) and re-validated.
- Raw HTML in CommonMark is escaped/stripped; `javascript:`, `data:`, `vbscript:` links and private/unreviewed image URLs are rejected.
- Media URLs must be `https://`, contain no query string (`?`) or fragment (`#`), and not target `localhost`, `.local`, `.internal`, or private IP ranges.
