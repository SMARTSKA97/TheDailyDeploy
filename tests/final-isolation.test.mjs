import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  evaluateDispatchPolicy,
  filterCorrelatedCandidates,
} from '../src/lib/publishing/dispatch-policy.mjs';
import { getPlatformAdapter } from '../src/lib/studio/adapters.ts';
import { computeApprovalHash, executePublicationJob } from '../src/lib/studio/orchestrator.ts';
import {
  validateSocialMediaAttachments,
  uploadLinkedInImage,
  uploadFacebookPhotoUnpublished,
} from '../src/lib/studio/social-media-upload.ts';

test('evaluateDispatchPolicy rejects unknown targets and inconsistent target/dry_run combinations', () => {
  assert.equal(evaluateDispatchPolicy({ target: 'qa-env', dryRun: false }).ok, false);
  assert.equal(evaluateDispatchPolicy({ target: 'dry-run', dryRun: false }).ok, false);
  assert.equal(evaluateDispatchPolicy({ target: 'staging', dryRun: true, enableStagingDeploy: 'true' }).ok, false);
  assert.equal(evaluateDispatchPolicy({ target: 'production', dryRun: true, enableProductionDeploy: 'true' }).ok, false);
});

test('evaluateDispatchPolicy isolates staging from production and blocks disabled gates', () => {
  // Dry run allowed with both gates off
  const dry = evaluateDispatchPolicy({ target: 'dry-run', dryRun: true });
  assert.equal(dry.ok, true);
  assert.equal(dry.canDeployStaging, false);
  assert.equal(dry.canDeployProduction, false);
  assert.equal(dry.canMutateNotion, false);
  assert.equal(dry.canPersistManifest, false);

  // Staging blocked when ENABLE_STAGING_DEPLOY is false
  assert.equal(
    evaluateDispatchPolicy({ target: 'staging', dryRun: false, enableStagingDeploy: 'false', enableProductionDeploy: 'true' }).ok,
    false
  );

  // Staging allowed when ENABLE_STAGING_DEPLOY is true while production is disabled,
  // and NEVER allowed to mutate production Notion or manifest!
  const stg = evaluateDispatchPolicy({
    target: 'staging',
    dryRun: false,
    enableStagingDeploy: 'true',
    enableProductionDeploy: 'false',
  });
  assert.equal(stg.ok, true);
  assert.equal(stg.canDeployStaging, true);
  assert.equal(stg.canDeployProduction, false);
  assert.equal(stg.canMutateNotion, false);
  assert.equal(stg.canPersistManifest, false);

  // Production blocked when ENABLE_PRODUCTION_DEPLOY is false (even if staging is enabled)
  assert.equal(
    evaluateDispatchPolicy({ target: 'production', dryRun: false, enableStagingDeploy: 'true', enableProductionDeploy: 'false' }).ok,
    false
  );

  // Production allowed only when explicitly enabled
  const prod = evaluateDispatchPolicy({
    target: 'production',
    dryRun: false,
    enableStagingDeploy: 'false',
    enableProductionDeploy: 'true',
  });
  assert.equal(prod.ok, true);
  assert.equal(prod.canDeployProduction, true);
  assert.equal(prod.canDeployStaging, false);
  assert.equal(prod.canMutateNotion, true);
  assert.equal(prod.canPersistManifest, true);
});

test('filterCorrelatedCandidates promotes only the matching publication and rejects drift', () => {
  const mdA = '## Post A\nExact approved text.';
  const fpA = crypto.createHash('sha256').update(mdA, 'utf8').digest('hex');
  const candidates = [
    { notionPageId: 'page-a', candidate: { id: 'uuid-a', revision: 2, markdown: mdA } },
    { notionPageId: 'page-b', candidate: { id: 'uuid-b', revision: 1, markdown: 'Unrelated due post' } },
  ];

  // Matching correlation isolates page-a and excludes page-b
  const ok = filterCorrelatedCandidates(candidates, {
    publicationId: 'page-a',
    approvedRevision: '2',
    contentFingerprint: fpA,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.correlated, true);
  assert.equal(ok.candidates.length, 1);
  assert.equal(ok.candidates[0].notionPageId, 'page-a');

  // Revision drift rejected
  const revMismatch = filterCorrelatedCandidates(candidates, {
    publicationId: 'page-a',
    approvedRevision: '3',
    contentFingerprint: fpA,
  });
  assert.equal(revMismatch.ok, false);

  // Content fingerprint mismatch rejected
  const fpMismatch = filterCorrelatedCandidates(candidates, {
    publicationId: 'page-a',
    approvedRevision: '2',
    contentFingerprint: '0'.repeat(64),
  });
  assert.equal(fpMismatch.ok, false);

  // Missing publication rejected
  const missing = filterCorrelatedCandidates(candidates, { publicationId: 'page-missing' });
  assert.equal(missing.ok, false);
});

test('manual destinations never claim published status automatically', async () => {
  const scheduledAtUtc = '2026-12-25T00:00:00.000Z';
  for (const dest of ['instagram', 'hashnode', 'reddit']) {
    const adapter = getPlatformAdapter(dest);
    const approvalHash = computeApprovalHash({
      notionPageId: 'page-man',
      contentRevision: 1,
      destination: dest,
      scheduledAtUtc,
      title: 'Manual Post',
      markdown: 'Body',
      mediaIds: [],
    });
    const res = await executePublicationJob(
      {
        id: `job-${dest}`,
        idempotencyKey: `idem-${dest}`,
        notionPageId: 'page-man',
        destination: dest,
        contentRevision: 1,
        approvedRevision: 1,
        approvalHash,
        approvedBy: 'admin',
        synthetic: false,
        dryRun: false,
        scheduledAtUtc,
        payload: { notionPageId: 'page-man', contentRevision: 1, title: 'Manual Post', markdown: 'Body' },
        mediaIds: [],
        status: 'scheduled',
        attempts: 0,
        maxAttempts: 3,
        nextRetryAtUtc: null,
        leaseOwner: null,
        leaseExpiresAtUtc: null,
        lastError: null,
      },
      adapter,
      { globalPause: false, workerId: 'w1', now: new Date('2026-12-25T01:00:00.000Z') }
    );
    assert.equal(res.job.status, 'manual-ready');
    assert.equal(res.receipt, undefined, `${dest} must never emit a published receipt`);
  }
});

test('social media validation fails closed on missing alt, bad hash, or excess count; uploads round-trip', async () => {
  const bytes = Buffer.from('fake-png-bytes');
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');

  assert.equal(
    validateSocialMediaAttachments('linkedin', [{ id: 'm1', data: bytes, mimeType: 'image/png', alt: '', sha256: sha }]).ok,
    false
  );
  assert.equal(
    validateSocialMediaAttachments('linkedin', [{ id: 'm1', data: bytes, mimeType: 'image/png', alt: 'Alt', sha256: '0'.repeat(64) }]).ok,
    false
  );
  assert.equal(
    validateSocialMediaAttachments(
      'x',
      Array.from({ length: 5 }, (_, i) => ({ id: `m${i}`, data: bytes, mimeType: 'image/png', alt: 'Alt', sha256: sha }))
    ).ok,
    false
  );
  assert.equal(
    validateSocialMediaAttachments('linkedin', [{ id: 'm1', data: bytes, mimeType: 'image/png', alt: 'Diagram', sha256: sha }]).ok,
    true
  );

  // LinkedIn 2-step image upload
  let putCalled = false;
  const liUpload = await uploadLinkedInImage(
    { id: 'm1', data: bytes, mimeType: 'image/png', alt: 'Diagram', sha256: sha },
    {
      accessToken: 'li_tok',
      authorUrn: 'urn:li:person:1',
      fetchImpl: async (url, init) => {
        if (String(url).includes('initializeUpload')) {
          return new Response(
            JSON.stringify({ value: { uploadUrl: 'https://upload.linkedin.test/put/1', image: 'urn:li:image:abc' } }),
            { status: 200 }
          );
        }
        if (init.method === 'PUT') {
          putCalled = true;
          return new Response(null, { status: 201 });
        }
        return new Response('unexpected', { status: 500 });
      },
    }
  );
  assert.equal(liUpload.ok, true);
  assert.equal(putCalled, true);
  assert.equal(liUpload.imageUrn, 'urn:li:image:abc');

  // Facebook unpublished photo upload
  const fbUpload = await uploadFacebookPhotoUnpublished(
    { id: 'm1', data: bytes, mimeType: 'image/png', alt: 'Screenshot', sha256: sha },
    {
      pageId: '12345',
      pageAccessToken: 'fb_tok',
      fetchImpl: async () => new Response(JSON.stringify({ id: 'fb_media_777' }), { status: 200 }),
    }
  );
  assert.equal(fbUpload.ok, true);
  assert.equal(fbUpload.mediaFbid, 'fb_media_777');
});
