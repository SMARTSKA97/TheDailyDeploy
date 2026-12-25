-- Migration 002: Harden publication_jobs constraints, lease recovery indexes,
-- destination_account_id binding, and schema_migrations tracking.
-- Safe to run on both existing installations (v1 studio.sql) and fresh databases.

BEGIN;

CREATE TABLE IF NOT EXISTS dailydeploy.schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 1. Add destination_account_id for approval hash binding parity
ALTER TABLE dailydeploy.publication_jobs
  ADD COLUMN IF NOT EXISTS destination_account_id TEXT;

-- 2. Replace content_kind constraint to include 'social-post'
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dailydeploy.publication_jobs'::regclass
      AND conname = 'publication_jobs_content_kind_check'
  ) THEN
    ALTER TABLE dailydeploy.publication_jobs
      DROP CONSTRAINT publication_jobs_content_kind_check;
  END IF;
END $$;

ALTER TABLE dailydeploy.publication_jobs
  ADD CONSTRAINT publication_jobs_content_kind_check
  CHECK (content_kind IN (
    'article', 'journal', 'tutorial', 'story', 'release-note', 'showcase', 'update', 'social-post'
  ));

-- 3. Replace status constraint to include 'dry-run'
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'dailydeploy.publication_jobs'::regclass
      AND conname = 'publication_jobs_status_check'
  ) THEN
    ALTER TABLE dailydeploy.publication_jobs
      DROP CONSTRAINT publication_jobs_status_check;
  END IF;
END $$;

ALTER TABLE dailydeploy.publication_jobs
  ADD CONSTRAINT publication_jobs_status_check
  CHECK (status IN (
    'draft', 'approved', 'scheduled', 'claimed', 'publishing',
    'reconciling', 'dry-run', 'published', 'failed', 'cancelled', 'manual-ready'
  ));

-- 4. Indexes for expired-lease recovery and interrupted-write reconciliation
CREATE INDEX IF NOT EXISTS publication_jobs_lease_idx
  ON dailydeploy.publication_jobs(status, lease_expires_at)
  WHERE status IN ('claimed', 'publishing');

INSERT INTO dailydeploy.schema_migrations (version)
VALUES ('002_studio_job_hardening')
ON CONFLICT (version) DO NOTHING;

GRANT SELECT ON dailydeploy.schema_migrations TO dailydeploy_app;

COMMIT;
