# CLAUDE.md

See [AGENTS.md](./AGENTS.md) for full repository rules, architecture, and commands.

## Quick Rules for Coding Agents
1. Read `INTEGRATION_CONTRACT.md`, `PLANS.md`, `PROGRESS.md`, and `DECISIONS.md` before making architectural changes.
2. Keep UI components decoupled from Notion; all content flows through `src/lib/content/provider.ts`.
3. Run `npm test` and `$env:ASTRO_TELEMETRY_DISABLED='1'; npm run build` after changes, and record results in `TEST_REPORT.md`.
4. Update `PROGRESS.md` and `HANDOVER.md` after each meaningful milestone.
