#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadManifest, loadPendingRelease, writeDeployReceipt } from '../src/lib/publishing/manifest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const REQUIRED_ROUTES = [
  'index.html',
  'projects/index.html',
  'journal/index.html',
  'articles/index.html',
  'changelog/index.html',
  'roadmap/index.html',
  'about/index.html',
  'rss.xml',
  'sitemap.xml',
  '404.html',
];

const SECRET_PATTERNS = [
  /NOTION_TOKEN/i,
  /ntn_[A-Za-z0-9]{20,}/,
  /secret_[A-Za-z0-9]{20,}/,
];

function walkFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function verifyDist() {
  const cfDefaultDir = path.join(ROOT_DIR, '.cloudflare', 'output', 'v1', 'workers', 'default');
  const cfAssetsDir = path.join(cfDefaultDir, 'assets');
  const scanRoot = fs.existsSync(cfDefaultDir) ? cfDefaultDir : DIST_DIR;
  const clientDir = fs.existsSync(cfAssetsDir)
    ? cfAssetsDir
    : fs.existsSync(path.join(DIST_DIR, 'client'))
      ? path.join(DIST_DIR, 'client')
      : DIST_DIR;

  if (!fs.existsSync(clientDir)) {
    throw new Error(`Build output directory not found: ${clientDir}`);
  }

  if (fs.existsSync(path.join(clientDir, 'preview'))) {
    throw new Error('Forbidden private preview directory found in production dist/preview');
  }

  for (const rel of REQUIRED_ROUTES) {
    const target = path.join(clientDir, rel);
    if (!fs.existsSync(target)) {
      throw new Error(`Missing required build artifact: ${rel}`);
    }
  }

  // Secret leak scan:
  // 1. Public client assets must NEVER contain NOTION_TOKEN identifier or token values.
  // 2. Server bundle must NEVER contain embedded ntn_* / secret_* token values.
  const clientFiles = walkFiles(clientDir);
  for (const file of clientFiles) {
    if (!/\.(html|js|mjs|css|xml|json|txt)$/i.test(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.test(content)) {
        throw new Error(`Potential secret leak (${pattern}) in public asset ${path.relative(ROOT_DIR, file)}`);
      }
    }
  }

  const serverBundleDir = path.join(scanRoot, 'bundle');
  const serverFiles = fs.existsSync(serverBundleDir) ? walkFiles(serverBundleDir) : [];
  for (const file of serverFiles) {
    if (!/\.(js|mjs|json)$/i.test(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
    for (const pattern of SECRET_PATTERNS.slice(1)) {
      if (pattern.test(content)) {
        throw new Error(`Embedded token value (${pattern}) in server bundle ${path.relative(ROOT_DIR, file)}`);
      }
    }
  }

  console.log(
    `Static dist verification passed (${clientFiles.length} public files + ${serverFiles.length} server files checked, 0 secret leaks).`,
  );
}

async function verifyLiveUrl(baseUrl) {
  const normalized = baseUrl.replace(/\/+$/, '');
  const paths = ['/', '/projects/', '/journal/', '/articles/', '/changelog/', '/roadmap/', '/about/', '/rss.xml', '/sitemap.xml'];

  for (const p of paths) {
    const url = `${normalized}${p}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Live verification failed for ${url}: HTTP ${res.status}`);
    }
  }

  const manifest = loadManifest();
  const pending = loadPendingRelease();
  const deployingEntries = Object.values(manifest.entries).filter((e) => e.status === 'Deploying');
  const verifiedEntries = [];

  for (const entry of deployingEntries) {
    const entryUrl = `${normalized}/journal/${entry.slug}/`;
    const res = await fetch(entryUrl);
    if (!res.ok) {
      throw new Error(`Live verification failed for deploying entry ${entryUrl}: HTTP ${res.status}`);
    }
    const html = await res.text();
    const expectedIdMarker = `data-entry-id="${entry.id}"`;
    const expectedRevMarker = `data-revision="${entry.revision}"`;
    if (!html.includes(expectedIdMarker) || !html.includes(expectedRevMarker)) {
      throw new Error(
        `Live verification failed for ${entryUrl}: expected ${expectedIdMarker} and ${expectedRevMarker} not found in deployed HTML`,
      );
    }
    verifiedEntries.push({
      id: entry.id,
      revision: entry.revision,
      slug: entry.slug,
      contentHash: entry.contentHash,
    });
  }

  const unpublishedSlugs = Array.isArray(pending?.unpublishedSlugs) ? pending.unpublishedSlugs : [];
  const verifiedUnpublished = [];
  for (const slug of unpublishedSlugs) {
    const removedUrl = `${normalized}/journal/${slug}/`;
    const res = await fetch(removedUrl);
    if (res.status !== 404 && res.status !== 410) {
      throw new Error(`Live verification failed: unpublished route ${removedUrl} still returned HTTP ${res.status}`);
    }
    verifiedUnpublished.push(slug);
  }

  writeDeployReceipt({
    url: normalized,
    verifiedAt: new Date().toISOString(),
    verifiedEntries,
    verifiedUnpublished,
  });

  console.log(
    `Live deployment verification passed for ${paths.length} endpoints + ${verifiedEntries.length} deploying entries at ${normalized}.`,
  );
}

async function main() {
  const urlArg = process.argv.find((a) => a.startsWith('--url='))?.split('=')[1];
  verifyDist();
  if (urlArg) {
    await verifyLiveUrl(urlArg);
  }
}

main().catch((err) => {
  console.error('verify-deployment failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
