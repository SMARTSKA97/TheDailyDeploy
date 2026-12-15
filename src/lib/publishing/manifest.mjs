import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SUPPORTED_CONTRACT_VERSION, validatePublicRecord } from './contract.mjs';

const __dirname = import.meta.url ? path.dirname(fileURLToPath(import.meta.url)) : '';
const ROOT_DIR = __dirname ? path.resolve(__dirname, '..', '..', '..') : process.cwd();
const DEFAULT_DATA_DIR = path.join(ROOT_DIR, 'data', 'publications');

/**
 * @typedef {Object} ManifestEntry
 * @property {string} id
 * @property {number} revision
 * @property {string} slug
 * @property {string} title
 * @property {'Deploying' | 'Published' | 'Failed'} status
 * @property {string} contentHash
 * @property {string} claimedAt
 * @property {string | null} deployedAt
 * @property {string | null} publishedAt
 * @property {string | null} notionPageId
 * @property {Array<{ id: string, url: string, localPath: string | null, alt: string, sha256: string | null }>} media
 */

export function createEmptyManifest() {
  return {
    contractVersion: SUPPORTED_CONTRACT_VERSION,
    updatedAt: new Date(0).toISOString(),
    entries: {},
    completedClaims: {},
    history: [],
  };
}

export function atomicWriteFileSync(targetPath, content, encoding = 'utf8') {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  fs.writeFileSync(tmpPath, content, encoding);
  fs.renameSync(tmpPath, targetPath);
}

export function getManifestPaths(dataDir = DEFAULT_DATA_DIR) {
  return {
    dataDir,
    manifestPath: path.join(dataDir, 'manifest.json'),
    entriesDir: path.join(dataDir, 'entries'),
    pendingReleasePath: path.join(dataDir, 'pending-release.json'),
    deployReceiptPath: path.join(dataDir, 'deploy-receipt.json'),
    runLedgerPath: path.join(dataDir, 'run-ledger.json'),
  };
}

export function loadManifest(dataDir = DEFAULT_DATA_DIR) {
  const { manifestPath } = getManifestPaths(dataDir);
  if (!fs.existsSync(manifestPath)) {
    return createEmptyManifest();
  }
  const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  return {
    ...createEmptyManifest(),
    ...raw,
    entries: raw.entries || {},
    completedClaims: raw.completedClaims || {},
    history: Array.isArray(raw.history) ? raw.history : [],
  };
}

export function saveManifest(manifest, dataDir = DEFAULT_DATA_DIR) {
  const { dataDir: dir, manifestPath, entriesDir } = getManifestPaths(dataDir);
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(entriesDir, { recursive: true });
  manifest.updatedAt = new Date().toISOString();
  atomicWriteFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

export function writePendingRelease(pendingRelease, dataDir = DEFAULT_DATA_DIR) {
  const { pendingReleasePath } = getManifestPaths(dataDir);
  atomicWriteFileSync(pendingReleasePath, `${JSON.stringify(pendingRelease, null, 2)}\n`, 'utf8');
}

export function loadPendingRelease(dataDir = DEFAULT_DATA_DIR) {
  const { pendingReleasePath } = getManifestPaths(dataDir);
  if (!fs.existsSync(pendingReleasePath)) return null;
  return JSON.parse(fs.readFileSync(pendingReleasePath, 'utf8'));
}

export function writeDeployReceipt(receipt, dataDir = DEFAULT_DATA_DIR) {
  const { deployReceiptPath } = getManifestPaths(dataDir);
  atomicWriteFileSync(deployReceiptPath, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
}

export function loadDeployReceipt(dataDir = DEFAULT_DATA_DIR) {
  const { deployReceiptPath } = getManifestPaths(dataDir);
  if (!fs.existsSync(deployReceiptPath)) return null;
  return JSON.parse(fs.readFileSync(deployReceiptPath, 'utf8'));
}

export function loadRunLedger(dataDir = DEFAULT_DATA_DIR) {
  const { runLedgerPath } = getManifestPaths(dataDir);
  if (!fs.existsSync(runLedgerPath)) return { runs: [] };
  const raw = JSON.parse(fs.readFileSync(runLedgerPath, 'utf8'));
  return { runs: Array.isArray(raw?.runs) ? raw.runs : [] };
}

export function appendRunLedgerEntry(runEntry, dataDir = DEFAULT_DATA_DIR) {
  const { runLedgerPath } = getManifestPaths(dataDir);
  const ledger = loadRunLedger(dataDir);
  ledger.runs.push(runEntry);
  if (ledger.runs.length > 100) {
    ledger.runs = ledger.runs.slice(-100);
  }
  atomicWriteFileSync(runLedgerPath, `${JSON.stringify(ledger, null, 2)}\n`, 'utf8');
  return ledger;
}

export function claimKey(id, revision) {
  return `${id}:${revision}`;
}

export function isClaimCompleted(manifest, id, revision) {
  return Boolean(manifest.completedClaims?.[claimKey(id, revision)]);
}

export function computeContentHash(publicRecord) {
  return crypto.createHash('sha256').update(JSON.stringify(publicRecord)).digest('hex');
}

/**
 * Writes a validated public.schema.json record to data/publications/entries/<slug>.json
 * and records it in the manifest. Preserves all other previously published entries.
 *
 * @param {ReturnType<typeof loadManifest>} manifest
 * @param {Record<string, any>} publicRecord
 * @param {{
 *   status?: 'Deploying' | 'Published',
 *   notionPageId?: string | null,
 *   mediaMeta?: any[],
 *   dataDir?: string,
 *   now?: Date
 * }} [options]
 */
export function upsertPublishedEntry(manifest, publicRecord, options = {}) {
  const {
    status = 'Deploying',
    notionPageId = null,
    mediaMeta = [],
    dataDir = DEFAULT_DATA_DIR,
    now = new Date(),
  } = options;

  const check = validatePublicRecord(publicRecord);
  if (!check.valid) {
    throw new Error(`Cannot persist invalid public record: ${check.errors.join('; ')}`);
  }

  for (const existing of Object.values(manifest.entries)) {
    if (existing.id !== publicRecord.id && existing.slug === publicRecord.slug) {
      throw new Error(
        `Slug collision: "${publicRecord.slug}" is already claimed by publication ${existing.id}`,
      );
    }
  }

  const { entriesDir } = getManifestPaths(dataDir);
  fs.mkdirSync(entriesDir, { recursive: true });

  const previous = manifest.entries[publicRecord.id];
  if (previous && previous.slug !== publicRecord.slug) {
    const oldFile = path.join(entriesDir, `${previous.slug}.json`);
    if (fs.existsSync(oldFile)) {
      fs.unlinkSync(oldFile);
    }
  }

  const entryFile = path.join(entriesDir, `${publicRecord.slug}.json`);
  atomicWriteFileSync(entryFile, `${JSON.stringify(publicRecord, null, 2)}\n`, 'utf8');

  const nowIso = now.toISOString();
  const contentHash = computeContentHash(publicRecord);

  manifest.entries[publicRecord.id] = {
    id: publicRecord.id,
    revision: publicRecord.revision,
    slug: publicRecord.slug,
    title: publicRecord.title,
    status,
    contentHash,
    claimedAt: nowIso,
    deployedAt: status === 'Published' ? nowIso : previous?.deployedAt ?? null,
    publishedAt: status === 'Published' ? (previous?.publishedAt ?? nowIso) : previous?.publishedAt ?? null,
    notionPageId,
    media: mediaMeta,
  };

  if (status === 'Published') {
    manifest.completedClaims[claimKey(publicRecord.id, publicRecord.revision)] = nowIso;
  }

  manifest.history.push({
    action: status === 'Published' ? 'published' : 'claimed',
    id: publicRecord.id,
    revision: publicRecord.revision,
    slug: publicRecord.slug,
    at: nowIso,
  });
}

/**
 * Marks all 'Deploying' entries as 'Published' after live deployment verification succeeds.
 */
export function confirmDeployingEntries(manifest, now = new Date()) {
  const nowIso = now.toISOString();
  const confirmed = [];

  for (const entry of Object.values(manifest.entries)) {
    if (entry.status === 'Deploying') {
      entry.status = 'Published';
      entry.deployedAt = nowIso;
      if (!entry.publishedAt) {
        entry.publishedAt = nowIso;
      }
      manifest.completedClaims[claimKey(entry.id, entry.revision)] = nowIso;
      manifest.history.push({
        action: 'confirmed_published',
        id: entry.id,
        revision: entry.revision,
        slug: entry.slug,
        at: nowIso,
      });
      confirmed.push(entry);
    }
  }

  return confirmed;
}

/**
 * Explicit unpublishing: removes an archived/unpublished entry from active manifest and entries/.
 */
export function unpublishEntry(manifest, id, dataDir = DEFAULT_DATA_DIR, now = new Date()) {
  const existing = manifest.entries[id];
  if (!existing) return false;

  const { entriesDir } = getManifestPaths(dataDir);
  const entryFile = path.join(entriesDir, `${existing.slug}.json`);
  if (fs.existsSync(entryFile)) {
    fs.unlinkSync(entryFile);
  }

  delete manifest.entries[id];
  manifest.history.push({
    action: 'unpublished',
    id,
    revision: existing.revision,
    slug: existing.slug,
    at: now.toISOString(),
  });
  return true;
}

/**
 * Loads all active public records from data/publications/entries/ validated against public.schema.json.
 */
export function loadPublishedRecords(dataDir = DEFAULT_DATA_DIR) {
  const manifest = loadManifest(dataDir);
  const { entriesDir } = getManifestPaths(dataDir);
  if (!fs.existsSync(entriesDir)) return [];

  const records = [];
  for (const entry of Object.values(manifest.entries)) {
    if (entry.status === 'Failed') continue;
    const filePath = path.join(entriesDir, `${entry.slug}.json`);
    if (!fs.existsSync(filePath)) continue;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const check = validatePublicRecord(parsed);
    if (!check.valid) continue;
    records.push({
      ...parsed,
      _manifest: {
        status: entry.status,
        deployedAt: entry.deployedAt,
        publishedAt: entry.publishedAt,
        mediaMeta: entry.media || [],
      },
    });
  }

  return records.sort((a, b) => Date.parse(b.developedAt) - Date.parse(a.developedAt));
}
