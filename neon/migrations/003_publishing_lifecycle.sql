-- Migration 003: Add dispatched/deploying/verifying lifecycle states and workflow correlation columns
-- Safe to run on top of 002_studio_job_hardening.sql.

BEGIN;

ALTER TABLE dailydeploy.publication_jobs
  ADD COLUMN IF NOT EXISTS workflow_run_id TEXT,
  ADD COLUMN IF NOT EXISTS external_ref TEXT,
  ADD COLUMN IF NOT EXISTS verified_url TEXT;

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
    'dispatched', 'deploying', 'verifying', 'reconciling',
    'dry-run', 'published', 'failed', 'cancelled', 'manual-ready'
  ));

DROP INDEX IF EXISTS dailydeploy.publication_jobs_lease_idx;
CREATE INDEX publication_jobs_lease_idx
  ON dailydeploy.publication_jobs(status, lease_expires_at)
  WHERE status IN ('claimed', 'publishing', 'dispatched', 'deploying', 'verifying');

INSERT INTO dailydeploy.schema_migrations (version)
VALUES ('003_publishing_lifecycle')
ON CONFLICT (version) DO NOTHING;

COMMIT;
