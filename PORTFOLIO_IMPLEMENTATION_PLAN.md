# Daily Deploy — Portfolio Design, Ideology & Visitor Analytics Implementation Plan

> Based on full source inspection of `../portfolio` and current `TheDailyDeploy` files.  
> **Scope:** Planning only — no runtime changes made. Keep `contract/*.json`, approval gates, Notion sync, and `StudioLayout` untouched.

---

## 1. Design & Ideology Audit (What We Are Mimicking from `portfolio`)

Before jumping into phases, here is every core design decision and engineering ideology extracted from `../portfolio`:

### A. Visual & Theme Ideology (`style.css`, `refine.css`, `polish.css`)
- **Two-tone editorial minimalism:** Stark dark/light canvas, single electric-lime punctuation accent (`#b9ed74` dark / `#44730c` light), zero heavy drop shadows, zero frosted glass cards (`backdrop-filter`), zero decorative teal gradients.
- **Punctuation & hierarchy:** Accent color is reserved for interactive signals, focus rings, the trailing period on display headings (`Daily Deploy<span>.</span>`), active nav markers, eyebrow bullets (`●`), and key numeric callouts.
- **Framed surfaces sparingly:** Most sections sit directly on the background separated by `1px solid var(--border)` hairline rules. Framed cards (`--surface` / `color-mix(in srgb, var(--ink) 2%, var(--bg))`) are reserved for galleries, charts, interactive widgets, and tools.
- **Typography:** Self-hosted `Geist Variable` (`@fontsource-variable/geist`) at `16px / 1.6`, tight negative tracking on headings (`-0.05em`), oversized hero `h1` (`clamp(64px, 7vw, 128px)` desktop, scaled down cleanly on mobile for `"Daily Deploy"`), monospace uppercase micro-labels (`12px`, `letter-spacing: 0.08em–1px`) for eyebrows/dates/tags, and `tabular-nums` for all metrics.
- **Generous gutters:** Outer width `calc(100% - 2 * clamp(16px, 5vw, 140px))` (capped ~`1560px`), prose column `68ch–72ch` / `850px`.
- **Zero-flash theme switching:** Inline pre-paint `<script>` reads `localStorage` (`dd-theme`) with `prefers-color-scheme` fallback, sets `data-theme`, keeps `color-scheme: dark | light` synced, and handles blocked storage gracefully.
- **Motion discipline:** All animations (`rise`, `drift`, SVG line drawing, `@view-transition { navigation: auto }`, progress bar) respect `prefers-reduced-motion: reduce`.
- **Print-first where appropriate:** Clean `@media print` rules strip chrome/buttons and switch to high-contrast light ink.

### B. Navigation & Discovery Ideology (`Layout.astro`, `interface.js`, `updates.ts`, `updates.css`)
- **Single quiet sticky header (`#bar`):** Wordmark `Daily Deploy<span>.</span>` + compact status dot (`● Evolving` → opens changelog/roadmap dialog) + primary links + `More ▾` `<details>` dropdown + Search icon (`Ctrl+K` / `⌘K` with hidden `<kbd>` on narrow screens) + Theme toggle + mobile drawer toggle.
- **Scroll-aware header:** Hides smoothly on downward scroll (`> 140px`, `.away`), reappears on upward scroll or `:focus-within` — never traps keyboard users.
- **3px accent scroll progress bar** fixed at top (`scaleX()` transform) + floating back-to-top button (`#back`) after `450px`.
- **Native `<dialog>` Command Palette:** Opens with `Ctrl/Cmd+K`, shows **Recently viewed** (`sessionStorage`), **Quick actions** (Toggle theme, Copy link/RSS), and grouped items (`Pages`, `Projects`, `Journal`, `Articles`) with substring + fuzzy matching (for queries >= 4 chars), `ArrowUp`/`ArrowDown`/`Enter`/`Escape`, and empty state.
- **Active maintenance signal:** Footer baseline shows copyright, `Actively maintained · Last updated [date]` (from git commit / latest published date), `Visitor dashboard ↗`, `Give feedback ↗`, `Privacy / Preferences`, and `Back to top ↑`.
- **Existing bug spotted in `TheDailyDeploy`:** `src/layouts/BaseLayout.astro` lines 66–84 contain a **duplicate `<div id="cmdk-backdrop">` accidentally placed inside `<head>`**. Fix this in Phase 2 when extracting the search dialog.

### C. Procedural SVG Art & Content Presentation (`Art.astro`, `Walkthrough.astro`, `pages/index.astro`)
- **Procedural hero backdrop:** Pure inline SVG thin lime paths (`aria-hidden="true"`, subtle `radial-gradient` mask fade, optional gentle pointer parallax when motion is allowed). For Daily Deploy, use commit → build → publish → release contour lines instead of portfolio mountain hills.
- **Deterministic per-project SVG artwork (`Art.astro`):** Every project gets a crisp, theme-aware vector card graphic derived deterministically from its slug (`grid`, `wave`, `rings`, `matrix`, `nodes`, `clock`), using `currentColor` and `var(--canvas)` / `var(--surface)` so it looks great in both dark and light modes with zero external image dependencies.
- **Fact strip (`.facts`):** Hairline-bordered horizontal strip of big numbers linking directly to their filtered index pages.
- **Editorial section rhythm:** Hero → Fact strip → Activity heatmap → Selected Projects (illustrated cards) → Latest Journal (ruled rows) → Technical Articles (lead + links) → Footer.

### D. Privacy-First First-Party Visitor Analytics (`analytics.js`, `attribution.js`, `Visitors.astro`, `visitors.js`, `traffic-insights.js`, `view-milestones.js`, `worker.js`, `migrations/0001_traffic.sql`)
- **Core ideology:** Zero third-party scripts, zero cookies, zero IPs, zero visitor IDs, zero full referrer URLs. Everything stored as hourly/lifetime **aggregate counters** in Cloudflare D1 (`WITHOUT ROWID` table keyed by `(kind, hour, label)`).
- **Allowlisted inputs only:** Only known public page keys, fixed action labels, allowlisted UTM sources/mediums/campaigns, and coarse screen-width buckets are accepted.
- **Small-audience suppression:** Countries with `< 5` sessions are folded into `Other`.
- **Live & resilient dashboard (`<dialog id="traffic">`):**
  - **6 tabs** (`Overview`, `Activity`, `Pages`, `Audience`, `Engagement`, `Milestones`) with full ARIA `tablist` keyboard navigation (`ArrowLeft`/`ArrowRight`/`Home`/`End`).
  - **Date controls:** Today, 7 / 30 / 90 / 180 / 365 days, This week, This month, custom start/end, previous/next shift, and **Hourly** mode (up to 7 days).
  - **Visuals:** Selectable SVG bar scrubber (Overview), calendar activity heatmap with drill-down to hourly (Activity), sparkline/table page ranking with search & pagination (Pages), conic-gradient device ring + Natural Earth world map + ranked breakdowns (Audience), ordered session funnel + link/action clicks + visible time by source (Engagement), lifetime counters + progressive view milestones (`10` to `100,000+`) with unlock dates (Milestones).
  - **Live polling & safety:** Refreshes every 15s *only* while dialog is open and tab is visible, cancels superseded `fetch` via `AbortController`, keeps last good data marked stale on error, and exports safe quoted CSV.
  - **Upgrade for Daily Deploy:** Default to **explicit opt-in** (stronger privacy posture than portfolio's opt-out), still honoring `GlobalPrivacyControl` and `DNT: 1`, and failing closed if storage/D1 is unavailable.

### E. Lightweight Feedback & Transparency (`Feedback.astro`, `feedback-options.js`, `privacy.astro`, `colophon.astro`)
- **Private feedback dialog:** Triggered from footer (`Give feedback ↗`), independent of analytics consent. Fixed topic selector (`Suggestion`, `Broken link`, `Outdated info`, `Question`), optional 1–5 usefulness rating, capped message (`maxlength="1200"`), honeypot field (`name="website"`), rate limit (`429` handling), and private D1 storage.
- **Transparency pages:** Dedicated `/privacy/` explaining exactly what is counted and stored, and a "How publishing works" `Walkthrough` section on `/about/` modeled after `portfolio/src/pages/colophon.astro`.

---

## 2. Proposed Homepage Reading Order

```text
Daily Deploy ●    Projects   Journal   Articles   More ▾    Search ⌘K   Theme
─────────────────────────────────────────────────────────────────────────────
● ENGINEERING JOURNAL  /  LAST PUBLISHED [date]

Daily                       |  thin SVG paths linking commit, build,
Deploy.                     |  validation & release nodes
[latest approved summary with link]
[Read latest entry →]   Browse projects ↗

─────────────────────────────────────────────────────────────────────────────
[N] Projects ↗     [N] Journal entries ↗     [N] Articles ↗     [N] Releases ↗
─────────────────────────────────────────────────────────────────────────────
Publishing activity          [existing 52-week heatmap + text summary]
─────────────────────────────────────────────────────────────────────────────
Selected projects            [up to 3 cards with deterministic SVG ProjectArt]
─────────────────────────────────────────────────────────────────────────────
Latest journal               [ruled editorial rows: date · project · outcome]
─────────────────────────────────────────────────────────────────────────────
Technical articles           [lead article + concise related list]
─────────────────────────────────────────────────────────────────────────────
Daily Deploy.   | Explore          | Journal        | Connect
                | Projects/About   | Changelog/RSS  | GitHub/Privacy
© Daily Deploy · Last updated [date] · Visitors ↗ · Feedback ↗ · Preferences · ↑
```

*Fallback rule:* If there are no journal entries, lead with the newest public article or project. Never fabricate deployment status from a timestamp.

---

## 3. Target Constraints (Do Not Break)

- Do **not** modify `../DeveloperIntelligence`, `INTEGRATION_CONTRACT.md`, or `contract/*.json`.
- Do **not** alter `StudioLayout.astro` or existing Studio edits (`media-studio.ts`, `notion-studio.ts`, `editorial-export.ts`, `zip-writer.ts`, `weekly-package.ts`). Scope the new design tokens strictly to public layouts.
- Never leak `NOTION_TOKEN`, private DB IDs, preview drafts, fixtures, or synthetic records into search indexes, counts, RSS, or visitor reports.
- Keep `src/lib/content/` (`ContentProvider`) decoupled from UI components.
- Do not enable scheduled production publishing or deploy to production without explicit authorization.

---

## 4. Phase-Wise Implementation Plan

> **Suggested release split:**  
> - **Release A (Phases 0–4):** Complete visual/UX transformation + theme + navigation + homepage + all public routes. Zero backend/database changes required.  
> - **Release B (Phases 5–7):** Opt-in **Neon Postgres** visitor analytics (shifted from Cloudflare D1, matching `portfolio/neon/portfolio.sql`), 6-tab visitor dashboard, feedback dialog, and full verification.

---

### Phase 0 — Baseline Capture & Safety Net
**Goal:** Lock down current behavior so visual and functional regressions are obvious immediately.

- [ ] Run and record baseline results in `TheDailyDeploy`:
  - `npm run check`
  - `npm test`
  - `npm run build`
  - `npm run verify-deploy`
- [ ] Record current public route list (`/`, `/projects/`, `/projects/[slug]/`, `/journal/`, `/journal/[slug]/`, `/articles/`, `/articles/[slug]/`, `/about/`, `/changelog/`, `/roadmap/`, `/blog/`, `/404`, `/rss.xml`, `/sitemap.xml`).
- [ ] Capture screenshots of `../portfolio` and `TheDailyDeploy` at `390px`, `768px`, and `1440px` in both dark and light themes (home, projects, detail, search dialog, footer).
- [ ] Verify existing Studio pages still use `StudioLayout.astro` and note which stylesheet imports they share with public pages (both currently import `src/styles/global.css` — plan a clean public scope class like `<html data-surface="public">` or a dedicated `src/styles/public.css` layer).
- [ ] Add/verify a test asserting private/draft/synthetic titles never appear in `./dist/` HTML, RSS, sitemap, or search index.

**Done when:** Baseline metrics and screenshots are saved, and Studio isolation strategy is confirmed.

---

### Phase 1 — Theme, Tokens, Typography & Motion Foundation
**Goal:** Replace the teal/glass aesthetic on public pages with the exact portfolio palette, type scale, and hairline geometry—without affecting Studio.

**Create / Update:**
- `package.json` (install `@fontsource-variable/geist` — or load local Geist Variable `.woff2` assets if avoiding new deps)
- `src/styles/public.css` (imported only by `BaseLayout.astro`, leaving `global.css` intact for `StudioLayout.astro`) OR scoped under `:root[data-surface="public"]`
- `src/layouts/BaseLayout.astro` (add `data-surface="public"` on public `<html>` and ensure pre-paint `dd-theme` script accepts only `'light' | 'dark'`, sets `colorScheme`, and handles blocked storage)

**Exact Token Map:**

| Role | Dark | Light | CSS Var |
|---|---|---|---|
| Background | `#0c0d0e` | `#fafbf8` | `--bg` |
| Primary ink | `#f5f5f2` | `#151716` | `--text` / `--ink` |
| Secondary ink | `#aaacae` | `#545853` | `--text-muted` |
| Hairline divider | `#2a2c2d` | `#d8dad6` | `--border` / `--line` |
| Accent (lime) | `#b9ed74` | `#44730c` | `--accent` |
| Surface | `#191f22` | `#ffffff` | `--surface` / `--bg-elevated` |
| Art / code canvas | `#11161a` | `#eef2eb` | `--canvas` / `--code-bg` |

- [ ] Replace teal accents, radial hero glow, frosted glass (`backdrop-filter`), and heavy shadows on public pages.
- [ ] Derive 5 distinct heatmap levels (`--heat-0`…`--heat-4`) from `--accent` and `--border` using `color-mix()` for both dark and light themes.
- [ ] Use background-colored ink (`color: var(--bg)`) on solid accent buttons (`.btn-primary`, `.cta`, active pills).
- [ ] Configure `Geist Variable` (`16px / 1.6`) + existing `JetBrains Mono` for code/metadata/eyebrows.
- [ ] Apply outer gutter `clamp(16px, 5vw, 140px)`, hero `h1` `clamp(64px, 7vw, 128px)` (tuned on `<680px` so `"Daily Deploy."` never overflows), and `68ch` prose width.
- [ ] Add `2px solid var(--accent)` `:focus-visible` outline (`outline-offset: 5px`), offset link underlines, `@view-transition { navigation: auto }`, and `prefers-reduced-motion: reduce` overrides.
- [ ] Add clean `@media print` stylesheet hiding chrome/buttons/bars.

**Done when:** Theme switches with zero flash, persists across reloads, passes WCAG contrast in both modes, has zero horizontal overflow at `320px` and `200%` zoom, and Studio looks unchanged.

---

### Phase 2 — Navigation, Search Palette & Footer Shell
**Goal:** Extract a clean modular public shell mirroring `portfolio/src/Layout.astro`, `interface.js`, and `updates.css`.

**Create / Update:**
- `src/components/SiteHeader.astro` (extracted from `BaseLayout.astro`)
- `src/components/SiteFooter.astro` (extracted from `BaseLayout.astro`)
- `src/components/SearchDialog.astro` (native `<dialog id="palette">`)
- `src/components/StatusDialog.astro` (native `<dialog id="status-dialog">` triggered by the `● Evolving` dot next to the wordmark)
- `src/scripts/interface.ts` (scroll-hide header, mobile drawer, search dialog, progress bar, back-to-top, `IntersectionObserver` `.arrive` reveals)
- `src/pages/search-index.json.ts` (static build-time JSON index from `contentProvider` public entries only — titles, summaries, tags, paths)

- [ ] **Bug fix:** Remove the stray duplicate `<div id="cmdk-backdrop">` inside `<head>` in `src/layouts/BaseLayout.astro`.
- [ ] Implement sticky header `#bar` with skip link, `Daily Deploy<span>.</span>` wordmark, optional status dot (`● Active`), primary links (`Projects`, `Journal`, `Articles`), `More ▾` `<details>` (`About`, `Changelog`, `Roadmap`, `Blog`), Search button (`Ctrl K`), Theme toggle icon (synced accessible name), and mobile menu toggle (`< 1000px`).
- [ ] Implement scroll-away header (`.away` on downscroll `> 140px`, disabled when menu/dropdown open or `:focus-within`).
- [ ] Load `/search-index.json` lazily on first Search open (keeps initial HTML lean); fallback gracefully to static links if fetch fails.
- [ ] Support `Ctrl/Cmd+K`, `ArrowUp`/`ArrowDown`, `Enter`, `Escape`, **Recently viewed** (`sessionStorage`), **Quick actions** (Toggle theme, Copy RSS URL), substring + fuzzy matching (`q.length >= 4`), no-match state, and focus return to trigger.
- [ ] Add `3px` accent scroll progress bar (`transform: scaleX()`) and floating back-to-top button (`#back`).
- [ ] Build 4-column editorial footer (`Brand`, `Explore`, `Journal`, `Connect`) + hairline baseline (`©`, `Last updated [date]`, `RSS`, `Sitemap`, placeholders hidden until Phase 5/7 endpoints exist, `Back to top ↑`).

**Done when:** Keyboard users can open/search/dismiss palette, status dialog, and mobile menu cleanly with restored focus, and all navigation works without JS.

---

### Phase 3 — Homepage & Reusable Editorial Components
**Goal:** Rebuild `src/pages/index.astro` using portfolio's rhythmic composition and procedural SVG art.

**Create / Update:**
- `src/components/HeroArt.astro` (decorative SVG paths representing commit → build → validate → release topology, subtle mask fade, optional pointer parallax)
- `src/components/ProjectArt.astro` (deterministic SVG card art keyed by project slug, inspired by `portfolio/src/Art.astro`, using `currentColor` + `var(--canvas)` / `var(--surface)`)
- `src/components/FactStrip.astro` (hairline-bordered metric links, `.facts`)
- `src/components/SectionHeading.astro` (eyebrow + tight `h2` + optional trailing accent dot & link)
- Update `src/components/ProjectCard.astro`, `JournalCard.astro`, `ArticleCard.astro`, `ActivityHeatmap.astro`
- Update `src/pages/index.astro`

- [ ] Build the hero block with eyebrow (`● ENGINEERING JOURNAL / LAST PUBLISHED [date]`), oversized `Daily Deploy.` heading, concise latest summary, primary CTA (`Read latest entry →`), secondary link (`Browse projects ↗`), and `HeroArt`.
- [ ] Add `FactStrip` linking live counts from `contentProvider.getStats()` to `/projects/`, `/journal/`, `/articles/`, `/changelog/`.
- [ ] Restyle `ActivityHeatmap.astro` to match the quiet editorial aesthetic, add keyboard-accessible day values + summary text equivalent, and include the 5-step legend.
- [ ] Upgrade `ProjectCard.astro` to image/art-led cards (`ProjectArt`, single title link — no nested `<a>`, hairline border, hover accent border, corner `↗` arrow).
- [ ] Style `JournalCard.astro` as clean hairline-ruled editorial rows (`date | project | title & outcome | ↗`).
- [ ] Style `ArticleCard.astro` as an editorial lead story + concise list.
- [ ] Handle zero, one, many, long-title, and missing-media edge cases cleanly.

**Done when:** All homepage counts reconcile with their target index pages, and every empty/long-title case renders cleanly on `390px`–`1440px`.

---

### Phase 4 — Roll Out Design to Every Public Route (Release A Gate)
**Goal:** Make every public route feel like one cohesive, portfolio-grade publication.

| Route | Portfolio Pattern to Mirror | Key Changes |
|---|---|---|
| `/projects/` | Projects gallery + filters | Keep all links rendered before JS; add Grid/List toggle (persisted in `localStorage`), tag/tech filter, search, match count, Reset button, and URL query sync so Back restores filters. |
| `/projects/[slug]/` | Case study + `WorkArt` + `viewer.js` | Show `ProjectArt` header, concise problem/decisions/outcome blocks, tech tags, repo/demo links, related journal entries, and a focus-managed native `<dialog>` media viewer for any screenshots. |
| `/journal/` & `/journal/[slug]/` | `Latest` + `timeline` + reading layout | Hairline timeline with accent dot markers, date column, concise cards; reading layout with prose measure, sticky outline (`aside` on wide screens), prev/next links, and RSS link. |
| `/articles/` & `/articles/[slug]/` | `Writing` + `reading` layout | Editorial index; article body with `68ch` measure, scrollable tables/code, copy/anchor heading links, prev/next links, and preserved sanitization. |
| `/about/` | `Colophon` + `Walkthrough.astro` | Restyle About + add an interactive **"How publishing works"** stepper (`Notion → Contract Gate → Sanitizer → Static Build → Daily Deploy`). |
| `/changelog/` & `/roadmap/` | Dated rows & `ProgressNote.astro` | Clean vertical timeline clearly separating shipped changes from planned work (amber dot note for in-progress items). |
| `/blog/` & `/posts/*` | Legacy Markdown posts | Verify `MarkdownPostLayout.astro` inherits the new prose, code, and theme styles cleanly. |
| `/404` | Clean recovery page | Oversized heading + Search trigger + Home / Latest Journal / Projects links. |

- [ ] Audit `ArticleBody.astro` and `MarkdownPostLayout.astro` for wrapping long URLs, responsive images, table overflow, and preserved HTML sanitization.
- [ ] **Release A Gate:** Re-run `npm run check`, `npm test`, `npm run build`, `npm run verify-deploy`. Verify screenshots across `390/768/1440px` in dark & light themes, keyboard flow, no-JS browsing, print view, and valid `/rss.xml` + `/sitemap.xml`.

---

### Phase 5 — Opt-In First-Party Visitor Analytics Backend (Neon Postgres)
**Goal:** Build the privacy-first **Neon Postgres** analytics pipeline modeled on `portfolio/neon/portfolio.sql`, `portfolio/scripts/neon.js`, `portfolio/worker.js`, `src/attribution.js`, and `src/analytics.js`, adapted to Astro's Cloudflare server entrypoint. **Analytics and feedback shifted from Cloudflare D1 to Neon Postgres.**

**Create / Update:**
- `neon/dailydeploy.sql` (target-specific Postgres schema `dailydeploy`, least-privilege role `dailydeploy_app`, tables `dailydeploy.traffic` and `dailydeploy.feedback` — separate from `portfolio`)
- `src/lib/traffic/attribution.ts` (allowlisted sources, mediums, campaigns, referrer host matching, channel grouping, CSV formula escaping)
- `src/lib/traffic/db.ts` (server-side Neon serverless HTTP SQL adapter reading `DAILYDEPLOY_DATABASE_URL` / `DATABASE_URL`, never exposed to client bundles)
- `src/lib/traffic/service.ts` (validation, bot/GPC/DNT rejection, bounded visible-time increments, hourly + lifetime aggregation, small-audience `< 5` country folding)
- `src/pages/api/visitors/event.ts` (`POST`, `export const prerender = false`)
- `src/pages/api/visitors/report.ts` (`GET`, `export const prerender = false`)
- `src/pages/privacy.astro` + footer Preferences `<dialog id="dd-privacy-dialog">`

**Key Rules:**
- [ ] Document counting rules, UTC/IST day boundary, retention window, owner/test exclusions, and small-audience suppression on `/privacy/`.
- [ ] **Opt-in by default:** Do not fire any POST beacon until the visitor opts in via Preferences (or explicit non-intrusive toggle). Honor `navigator.globalPrivacyControl` and `navigator.doNotTrack === '1'`. Fail closed on storage errors.
- [ ] Validate origin, user-agent (exclude bots/crawlers/headless), allowlisted `page` path, bounded `seconds` (`1–3600`), fixed `action` labels, and screen-width buckets. Never store raw URLs, query strings, IPs, visitor IDs, search terms, or full referrers.
- [ ] Track views, daily browser estimates (first load per day in `localStorage`), sessions (30-min idle timeout), 5-min active pulses, visible tab time, and selected clicks (GitHub, Live Demo, RSS, Project view).
- [ ] Add basic rate limiting / input size caps and ensure missing D1 binding returns `503` without affecting any public page render.
- [ ] Write deterministic unit/integration tests covering midnight rollover, two tabs, reload, repeated events, invalid payloads, opt-out clearing, and DB outage.

**Done when:** Local D1 events reconcile accurately across hourly and lifetime buckets, zero requests occur before opt-in or on `/studio` / `/preview`, and reports expose aggregates only.

---

### Phase 6 — Visitor Analytics Dashboard (Build 6a → 6b → 6c)
**Goal:** Port the 6-tab native `<dialog id="traffic">` experience from `portfolio/src/Visitors.astro`, `visitors.js`, `traffic-insights.js`, and `view-milestones.js`.

**Create / Update:**
- `src/components/VisitorDashboard.astro` (modal trigger + 6-tab dialog shell, lazy-loads script & data only on open)
- `src/scripts/visitors.ts` (tab keyboard nav, polling every 15s while open & visible, `AbortController`, date controls, pagination, stale/retry states)
- `src/scripts/traffic-insights.ts` (overview delta math, heatmap drill-down, device ring, country map, engagement ranks, safe CSV export with formula-injection escaping)
- `src/scripts/view-milestones.ts` (progressive view thresholds `10 → 100k+`, unlock date reconciliation)
- Optional static asset: `public/traffic-map.json` (Natural Earth simplified country paths, only loaded on Audience tab open)

**Incremental Delivery:**
- [ ] **6a — Overview:** Daily visitors, sessions, page views, preceding-period % delta, selectable SVG bar chart with keyboard scrubber (`input[type=range]`), peak day, average session time, and average visible time with sample denominators (`—` when zero).
- [ ] **6b — Activity & Pages:** Calendar heatmap (distinguishing missing data from zero) with click/Enter drill-down to hourly view; searchable, paginated page ranking toggling between sparkline list and table view.
- [ ] **6c — Audience, Engagement & Milestones:** Conic-gradient device ring, country map (`< 5` grouped as `Other`), channel/source/browser/OS/width/campaign breakdowns; Engagement adapted to Daily Deploy (**Project views**, **Article/Journal reads**, **RSS/GitHub/Demo clicks**, visible time by source, optional ordered session funnel); Lifetime totals + milestone progress bar & history.
- [ ] Date controls: Today, 7 / 30 (default) / 90 / 180 / 365 days, This week, This month, custom range, prev/next shift, and Hourly mode (≤ 7 days).
- [ ] Safe CSV export of currently visible aggregates (quote + neutralize leading `=`, `+`, `-`, `@`).
- [ ] Closing dialog immediately aborts in-flight requests and stops polling.

**Done when:** Every tab reconciles with seeded local D1 fixtures, zero denominators display cleanly, CSV matches the active range, and initial page load ships zero dashboard JS.

---

### Phase 7 — Feedback Dialog, Resilience & Final Verification (Release B Gate)
**Goal:** Add private reader feedback and verify graceful degradation across every failure mode.

**Create / Update:**
- `migrations/0002_feedback.sql` (private table — never exposed in public reports)
- `src/lib/feedback/options.ts` (`['Suggestion', 'Broken link', 'Outdated info', 'Question', 'Appreciation']`)
- `src/pages/api/feedback.ts` (`POST`, `export const prerender = false`, honeypot, length caps, rate limit returning `429`)
- `src/components/FeedbackDialog.astro` (triggered from footer on public pages except `/404`, independent of analytics consent)
- Update `RUNBOOK.md` with D1 binding setup, migration commands, feature flags, and rollback steps.

- [ ] Test pending, success (`201`/`204`), rate-limited (`429`), offline, and retry states on the feedback form.
- [ ] Add independent config/env feature flags to toggle **analytics collection**, **visitor dashboard**, and **feedback** separately for instant rollback.
- [ ] Run full verification:
  - `npm run check`, `npm test`, `npm run build`, `npm run verify-deploy`
  - Local Cloudflare/D1 integration tests simulating both endpoints returning `503` (public site must remain 100% readable)
  - Cross-theme (`dark`/`light`) & cross-viewport (`390`/`768`/`1440px`) screenshot diff
  - Confirm `StudioLayout` is unaffected and no visitor/feedback bundle leaks onto initial reading paths.

**Done when:** Release B gate passes with privacy defaults reviewed, local tests green, no private paths in reports, and RUNBOOK documented. Production deployment remains gated on explicit authorization.

---

## 5. Quick Execution Order

| Step | Work | Deliverable |
|---|---|---|
| 1 | Phase 0 + Phase 1 | Baseline + public theme tokens, Geist Variable, zero-flash toggle |
| 2 | Phase 2 | Extracted header/footer, lazy search dialog (fixes duplicate `#cmdk-backdrop`), status dialog |
| 3 | Phase 3 | New homepage, `HeroArt`, `ProjectArt`, `FactStrip`, restyled cards & heatmap |
| 4 | Phase 4 | Full public route parity + **Release A** review gate |
| 5 | Phase 5 | Opt-in Neon Postgres traffic schema (`neon/dailydeploy.sql`), API endpoints, `/privacy/`, preferences modal |
| 6 | Phase 6a → 6b → 6c | Visitor dashboard tabs (`VisitorDashboard.astro`: Overview → Activity/Pages → Audience/Engagement/Milestones) |
| 7 | Phase 7 | Feedback dialog (`Feedback.astro` + `/api/feedback` on Neon Postgres), outage drills & **Release B** gate |
