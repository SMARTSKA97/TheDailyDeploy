# Daily Deploy Studio — Architecture & Multi-Platform Publishing Specification

**Status:** Design & Foundation Implemented (Dry-Run Safe; Production Workers Disabled Pending Explicit Authorization)  
**Contract Baseline:** `INTEGRATION_CONTRACT.md` v1.0.0 (unchanged)  
**Database Migration:** `neon/studio.sql` (schema `dailydeploy`, role `dailydeploy_app`)

---

## 1. Source of Truth & Field Ownership

To prevent split-brain conflicts, every field has **exactly one** authoritative owner:

| Domain | Authoritative Owner | Notes |
|---|---|---|
| Editorial content (title, Markdown, slug, tags, project link, story relations, revision) | **Notion** | Authoritative editorial repository; optimistic concurrency via `last_edited_time` & `Revision`. |
| Developer Intelligence candidates & Friday generation schedule | **Developer Intelligence → Notion** | Strictly read-only from Studio's perspective; never overwritten by publication workers. |
| Private durable media binaries (screenshots, diagrams, GIFs, video, PDFs) | **Cloudflare R2** (`STUDIO_MEDIA_BUCKET`) + Notion attachments | SHA-256 deduplicated, magic-byte validated, SVG sanitized, clearance-gated. |
| Publication jobs, leases, retries, backoff, global pause | **Neon Postgres** (`dailydeploy.publication_jobs`, `studio_settings`) | Approval-bound immutable snapshots; atomic claiming prevents duplicates. |
| Publication receipts & external post IDs/URLs | **Neon Postgres** (`dailydeploy.publication_receipts`) | Append-only proof of publication or reconciliation. |
| Platform account metadata & encrypted credentials | **Neon Postgres** (`dailydeploy.platform_accounts`) | Envelope-encrypted server-side (`AES-256-GCM`); zero plaintext in logs or client bundles. |
| Operational audit history | **Neon Postgres** (`dailydeploy.studio_audit_log`) | Immutable log of approvals, cancellations, reschedules, retries, and pauses. |
| Public analytics & reader feedback | **Neon Postgres** (`dailydeploy.traffic`, `dailydeploy.feedback`) | Opt-in aggregates only; zero visitor IDs or IPs. |
| Platform performance metrics | **Neon Postgres** (`dailydeploy.platform_metrics`) | Authorized API pulls or manual entries linked to receipts. |

---

## 2. Publication State Machine

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> approved: Human approval (binds revision, media, destination, UTC time)
  approved --> scheduled: Scheduled timestamp set
  approved --> manual_ready: Unsupported API destination (IG/Hashnode/Reddit)
  scheduled --> claimed: Atomic worker claim (lease granted)
  claimed --> publishing: Adapter invoked (dry-run or authorized live)
  publishing --> published: Confirmed post ID & URL receipt
  publishing --> reconciling: Ambiguous timeout / 5xx external response
  reconciling --> published: External post found & verified
  reconciling --> failed: Confirmed absent & retry cap hit
  publishing --> scheduled: Transient error (bounded retry + backoff)
  publishing --> failed: Permanent error or max_attempts reached
  draft --> cancelled
  approved --> cancelled
  scheduled --> cancelled
  published --> [*]
```

### Hard Safety Invariants
1. **Approval Binding Hash (`SHA-256`):** Computed over `{ notionPageId, contentRevision, destination, scheduledAtUtc, contentHash, mediaIds }`. Any material edit bumps `Revision` in Notion and invalidates prior approval.
2. **Never Publish Unapproved / Synthetic / Draft:** Enforced in both `approveWebsitePublication()` and `claimAndExecuteJob()`.
3. **Zero AI Dependency at Publish Time:** Workers only execute frozen `payload_snapshot` records.
4. **Ambiguous Result Reconciliation:** Network timeouts or `5xx` responses after a write move the job to `reconciling` instead of blindly retrying and creating duplicate posts.
5. **Global Pause Switch:** `studio_settings.global_pause = true` halts all job claiming immediately without losing queued jobs.
6. **UTC Storage / `Asia/Kolkata` Display:** All timestamps persist in UTC (`TIMESTAMPTZ`) and render in `Asia/Kolkata` (`+05:30`).

---

## 3. Platform Adapters & API Feasibility

| Destination | Mode | Official API / Notes |
|---|---|---|
| `daily-deploy` | Automated (verified) | Static build + deploy verification receipt via existing CI/CD. |
| `portfolio` | Automated (content sync) | Syncs approved project/article metadata into portfolio content contract. |
| `linkedin` | Official API (OAuth 2.0) | Member UGC / Posts API (`w_member_social`). Validate token expiry & media upload limits before enabling live. |
| `facebook` | Official API (Graph API) | Page feed publishing (`pages_manage_posts`, `pages_read_engagement`). Requires Page access token. |
| `x` | Official API (v2) | Posts endpoint with thread chaining (`splitIntoXThread`). Check tier rate limits & write scope. |
| `devto` | Official API (API key) | `POST https://dev.to/api/articles` (`api-key` header). Supports Markdown, tags, canonical URL. |
| `instagram` | **Manual queue** | Graph API requires Business/Creator account + public media URL; no unofficial browser automation. |
| `hashnode` | **Manual queue** | GraphQL API exists; verify personal access token & publication ID before promoting from manual queue. |
| `reddit` | **Manual queue** | Strict API commercial/rate rules & subreddit moderation; manual queue ensures compliant posting. |

All external adapters default to **`dryRun: true`** and require explicit operator authorization + valid server-side credentials before live activation.

---

## 4. Security Design
- **Authentication:** Cloudflare Access RS256 JWT validation + `STUDIO_ADMIN_EMAIL` allowlist in production; localhost-only signed dev sessions in dev (`auth.ts`).
- **CSRF & Host Guard:** Same-origin check, `X-Studio-CSRF` header, and `STUDIO_ALLOWED_HOSTS` allowlist.
- **Credential Storage:** `encrypted_credentials` stores `AES-256-GCM` ciphertext encrypted with a server-side master key (`STUDIO_CREDENTIAL_KEY`) and versioned `key_version` for rotation. Never logged or returned to client APIs.
- **Media Clearance:** Magic-byte validation, SVG sanitization, SHA-256 integrity, and explicit clearance gate prevent private/unapproved assets from entering public builds.
- **AI Editorial Export:** `editorial-export.ts` streams actual authorized media binaries with `MEDIA_MANIFEST.json`, redacts signed URLs, and reports missing assets explicitly.

---

## 5. Mermaid Diagram Handling by Destination
Implemented in `src/lib/studio/mermaid-pipeline.ts`:
- **Native rendering (`daily-deploy`, `portfolio`):** Preserves fenced ```` ```mermaid ```` blocks so the site renders crisp, theme-aware vector diagrams automatically.
- **Image conversion (`linkedin`, `facebook`, `x`, `devto`, `hashnode`, `instagram`, `reddit`):** Every Mermaid block is extracted by deterministic `SHA-256` hash (`mermaid-<hash12>.png`) and replaced with a stored image asset reference (`![alt](assetUrl)`). Missing rendered images are surfaced explicitly so raw Mermaid code is never accidentally posted to non-Mermaid platforms.
