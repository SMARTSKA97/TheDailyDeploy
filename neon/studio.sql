-- Daily Deploy Studio — Durable Publishing, Accounts, Receipts & Metrics Schema
-- Run as the database owner in Neon Postgres after neon/dailydeploy.sql.
-- Notion remains the authoritative editorial repository; Postgres owns operational execution state.

BEGIN;

CREATE SCHEMA IF NOT EXISTS dailydeploy;
REVOKE ALL ON SCHEMA dailydeploy FROM PUBLIC;

-- 1. Operational settings (global pause switch, dry-run mode, missed-run policy)
CREATE TABLE IF NOT EXISTS dailydeploy.studio_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO dailydeploy.studio_settings (key, value, updated_by)
VALUES
  ('global_pause', 'false'::jsonb, 'system-init'),
  ('default_dry_run', 'true'::jsonb, 'system-init'),
  ('missed_run_policy', '"queue-for-review"'::jsonb, 'system-init')
ON CONFLICT (key) DO NOTHING;

-- 2. Connected platform accounts (metadata + envelope-encrypted secrets only; never plaintext)
CREATE TABLE IF NOT EXISTS dailydeploy.platform_accounts (
  id UUID PRIMARY KEY,
  platform TEXT NOT NULL CHECK (platform IN (
    'daily-deploy', 'portfolio', 'linkedin', 'facebook', 'x', 'devto',
    'instagram', 'hashnode', 'reddit'
  )),
  account_label TEXT NOT NULL,
  external_account_id TEXT,
  connection_mode TEXT NOT NULL CHECK (connection_mode IN ('oauth', 'api-key', 'manual')),
  status TEXT NOT NULL DEFAULT 'disconnected' CHECK (status IN (
    'connected', 'expired', 'error', 'disconnected', 'manual-only'
  )),
  capabilities JSONB NOT NULL DEFAULT '{}'::jsonb,
  encrypted_credentials TEXT,
  key_version TEXT,
  token_expires_at TIMESTAMPTZ,
  last_health_check_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_accounts_platform_idx ON dailydeploy.platform_accounts(platform);

-- 3. Durable per-destination publication jobs (approval-bound snapshot)
CREATE TABLE IF NOT EXISTS dailydeploy.publication_jobs (
  id UUID PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  notion_page_id TEXT NOT NULL,
  content_kind TEXT NOT NULL CHECK (content_kind IN (
    'article', 'journal', 'tutorial', 'story', 'release-note', 'showcase', 'update', 'social-post'
  )),
  destination TEXT NOT NULL CHECK (destination IN (
    'daily-deploy', 'portfolio', 'linkedin', 'facebook', 'x', 'devto',
    'instagram', 'hashnode', 'reddit'
  )),
  destination_account_id TEXT,
  content_revision INTEGER NOT NULL CHECK (content_revision >= 1),
  approved_revision INTEGER CHECK (approved_revision >= 1),
  approval_hash TEXT NOT NULL,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  synthetic BOOLEAN NOT NULL DEFAULT false,
  dry_run BOOLEAN NOT NULL DEFAULT true,
  scheduled_at_utc TIMESTAMPTZ NOT NULL,
  payload_snapshot JSONB NOT NULL,
  media_manifest JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN (
    'draft', 'approved', 'scheduled', 'claimed', 'publishing',
    'reconciling', 'dry-run', 'published', 'failed', 'cancelled', 'manual-ready'
  )),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  next_retry_at TIMESTAMPTZ,
  lease_owner TEXT,
  lease_expires_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS publication_jobs_due_idx ON dailydeploy.publication_jobs(status, scheduled_at_utc);
CREATE INDEX IF NOT EXISTS publication_jobs_page_idx ON dailydeploy.publication_jobs(notion_page_id, destination);
CREATE INDEX IF NOT EXISTS publication_jobs_lease_idx ON dailydeploy.publication_jobs(status, lease_expires_at) WHERE status IN ('claimed', 'publishing');

CREATE TABLE IF NOT EXISTS dailydeploy.schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO dailydeploy.schema_migrations (version)
VALUES ('002_studio_job_hardening')
ON CONFLICT (version) DO NOTHING;

-- 4. Durable immutable publication receipts
CREATE TABLE IF NOT EXISTS dailydeploy.publication_receipts (
  id UUID PRIMARY KEY,
  job_id UUID NOT NULL REFERENCES dailydeploy.publication_jobs(id) ON DELETE RESTRICT,
  destination TEXT NOT NULL,
  external_post_id TEXT,
  external_url TEXT,
  content_revision INTEGER NOT NULL,
  approval_hash TEXT NOT NULL,
  dry_run BOOLEAN NOT NULL DEFAULT true,
  outcome TEXT NOT NULL CHECK (outcome IN ('published', 'verified', 'reconciled', 'dry-run')),
  response_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  published_at_utc TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS publication_receipts_job_uidx ON dailydeploy.publication_receipts(job_id);

-- 5. Platform analytics metrics (API-collected or manual entry)
CREATE TABLE IF NOT EXISTS dailydeploy.platform_metrics (
  id BIGSERIAL PRIMARY KEY,
  receipt_id UUID NOT NULL REFERENCES dailydeploy.publication_receipts(id) ON DELETE CASCADE,
  destination TEXT NOT NULL,
  captured_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  source TEXT NOT NULL CHECK (source IN ('api', 'manual')),
  impressions BIGINT,
  likes BIGINT,
  comments BIGINT,
  shares BIGINT,
  clicks BIGINT,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS platform_metrics_receipt_idx ON dailydeploy.platform_metrics(receipt_id, captured_at_utc DESC);

-- 6. Immutable operational audit trail
CREATE TABLE IF NOT EXISTS dailydeploy.studio_audit_log (
  id BIGSERIAL PRIMARY KEY,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS studio_audit_log_created_idx ON dailydeploy.studio_audit_log(created_at_utc DESC);

-- Least-privilege grants for dailydeploy_app
GRANT USAGE ON SCHEMA dailydeploy TO dailydeploy_app;
GRANT SELECT, INSERT, UPDATE ON dailydeploy.studio_settings TO dailydeploy_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON dailydeploy.platform_accounts TO dailydeploy_app;
GRANT SELECT, INSERT, UPDATE ON dailydeploy.publication_jobs TO dailydeploy_app;
GRANT SELECT, INSERT ON dailydeploy.publication_receipts TO dailydeploy_app;
GRANT SELECT, INSERT ON dailydeploy.platform_metrics TO dailydeploy_app;
GRANT SELECT, INSERT ON dailydeploy.studio_audit_log TO dailydeploy_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA dailydeploy TO dailydeploy_app;

COMMIT;
