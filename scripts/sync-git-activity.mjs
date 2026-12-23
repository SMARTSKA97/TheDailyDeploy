#!/usr/bin/env node
/**
 * Read-only git commit activity aggregator.
 * Scans sibling repositories for commit counts over the last 365 days and writes
 * aggregate daily counts (no commit messages, emails, or file contents) to data/activity/git-commits.json.
 *
 * Usage:
 *   node scripts/sync-git-activity.mjs
 *   node scripts/sync-git-activity.mjs --root D:\Workspace\Solo --days 365
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);

function readFlag(name, fallback) {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const scanRoot = path.resolve(readFlag('--root', path.dirname(REPO_ROOT)));
const days = Math.max(30, Math.min(730, Number(readFlag('--days', '365')) || 365));
const outPath = path.join(REPO_ROOT, 'data', 'activity', 'git-commits.json');

const dailyCounts = new Map();
const repoTotals = {};
const scannedRepos = [];

let entries = [];
try {
  entries = fs.readdirSync(scanRoot, { withFileTypes: true });
} catch {
  console.warn(`Cannot read scan root: ${scanRoot}`);
}

for (const entry of entries) {
  if (!entry.isDirectory()) continue;
  const repoDir = path.join(scanRoot, entry.name);
  if (!fs.existsSync(path.join(repoDir, '.git'))) continue;

  try {
    const stdout = execFileSync(
      'git',
      ['-C', repoDir, 'log', '--no-merges', `--since=${days} days ago`, '--format=%cs'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const lines = stdout.split(/\r?\n/).filter((l) => /^\d{4}-\d{2}-\d{2}$/.test(l));
    if (lines.length === 0) continue;
    scannedRepos.push(entry.name);
    repoTotals[entry.name] = lines.length;
    for (const day of lines) {
      dailyCounts.set(day, (dailyCounts.get(day) || 0) + 1);
    }
  } catch {
    // Skip repos that fail or deny read access (e.g., sandbox boundaries).
  }
}

const byDate = Object.fromEntries(
  [...dailyCounts.entries()].sort((a, b) => a[0].localeCompare(b[0]))
);
const totalCommits = Object.values(byDate).reduce((sum, n) => sum + n, 0);

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(
  outPath,
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      windowDays: days,
      totalCommits,
      repos: scannedRepos.sort(),
      repoTotals,
      byDate,
    },
    null,
    2
  ) + '\n',
  'utf8'
);

console.log(
  `Synced ${totalCommits} git commits across ${scannedRepos.length} repositories -> ${path.relative(REPO_ROOT, outPath)}`
);
