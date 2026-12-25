import crypto from 'node:crypto';

export const ALLOWED_DEPLOY_TARGETS = new Set(['dry-run', 'staging', 'production']);

/**
 * Validates deployment target, dry-run consistency, and independent activation gates.
 * Prevents unknown targets, inconsistent combinations, and staging mutations of production.
 *
 * @param {{
 *   target?: string,
 *   dryRun?: boolean | string,
 *   eventName?: string,
 *   enableStagingDeploy?: string | boolean,
 *   enableProductionDeploy?: string | boolean,
 * }} input
 */
export function evaluateDispatchPolicy(input = {}) {
  const eventName = String(input.eventName || 'workflow_dispatch');
  const rawTarget = String(input.target || '').trim().toLowerCase();
  const target = rawTarget || (eventName === 'schedule' ? 'production' : 'dry-run');

  if (!ALLOWED_DEPLOY_TARGETS.has(target)) {
    return {
      ok: false,
      error: `Unknown deploy target "${target}". Allowed values: dry-run, staging, production.`,
    };
  }

  const dryRunProvided = input.dryRun !== undefined && input.dryRun !== null && String(input.dryRun).trim() !== '';
  const dryRun = dryRunProvided
    ? String(input.dryRun).toLowerCase() === 'true' || input.dryRun === true
    : target === 'dry-run';

  // Reject inconsistent target / dry_run combinations
  if (target === 'dry-run' && !dryRun) {
    return { ok: false, error: 'Inconsistent flags: target="dry-run" requires dry_run=true.' };
  }
  if ((target === 'staging' || target === 'production') && dryRun) {
    return {
      ok: false,
      error: `Inconsistent flags: target="${target}" cannot run with dry_run=true. Use target="dry-run".`,
    };
  }

  const stagingEnabled = input.enableStagingDeploy === true || input.enableStagingDeploy === 'true';
  const prodEnabled = input.enableProductionDeploy === true || input.enableProductionDeploy === 'true';

  if (target === 'staging' && !stagingEnabled) {
    return {
      ok: false,
      error: 'Refusing staging deployment: ENABLE_STAGING_DEPLOY is not "true".',
    };
  }
  if (target === 'production' && !prodEnabled) {
    return {
      ok: false,
      error: 'Refusing production deployment: ENABLE_PRODUCTION_DEPLOY is not "true".',
    };
  }

  return {
    ok: true,
    target,
    dryRun,
    canDeployStaging: target === 'staging' && stagingEnabled,
    canDeployProduction: target === 'production' && prodEnabled,
    // CRITICAL: Staging NEVER mutates production Notion states or main branch manifests.
    canMutateNotion: target === 'production' && prodEnabled,
    canPersistManifest: target === 'production' && prodEnabled,
  };
}

/**
 * Filters candidate publications to ONLY the single correlated publication when
 * a dispatch specifies publication_id / approved_revision / content_fingerprint.
 */
export function filterCorrelatedCandidates(candidates, correlation = {}) {
  const pubId = String(correlation.publicationId || '').trim();
  const approvedRevRaw = correlation.approvedRevision;
  const approvedRev =
    approvedRevRaw !== undefined && approvedRevRaw !== null && String(approvedRevRaw).trim() !== ''
      ? Number(approvedRevRaw)
      : null;
  const fingerprint = String(correlation.contentFingerprint || '').trim().toLowerCase();

  if (!pubId) {
    return { ok: true, candidates, correlated: false };
  }

  const matched = candidates.filter((entry) => {
    const c = entry.candidate || entry;
    return entry.notionPageId === pubId || c.id === pubId;
  });

  if (matched.length === 0) {
    return {
      ok: false,
      candidates: [],
      correlated: true,
      error: `Correlated publication "${pubId}" was not found among Available to Deploy rows.`,
    };
  }

  const target = matched[0];
  const cand = target.candidate || target;

  if (approvedRev !== null && Number.isFinite(approvedRev) && cand.revision !== approvedRev) {
    return {
      ok: false,
      candidates: [],
      correlated: true,
      error: `Correlated revision mismatch for "${pubId}": expected rev ${approvedRev}, found rev ${cand.revision}.`,
    };
  }

  if (fingerprint) {
    const actualFp = crypto.createHash('sha256').update(String(cand.markdown || ''), 'utf8').digest('hex');
    if (actualFp !== fingerprint) {
      return {
        ok: false,
        candidates: [],
        correlated: true,
        error: `Correlated content_fingerprint mismatch for "${pubId}" (content changed since approval).`,
      };
    }
  }

  return { ok: true, candidates: [target], correlated: true };
}
