#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { syncPreviewFromNotion } from '../src/lib/publishing/preview-sync.mjs';

const require = createRequire(import.meta.url);
const astroPkgPath = require.resolve('astro/package.json');
const astroPkg = JSON.parse(fs.readFileSync(astroPkgPath, 'utf8'));
const binRel = typeof astroPkg.bin === 'string' ? astroPkg.bin : astroPkg.bin.astro;
const ASTRO_BIN = path.resolve(path.dirname(astroPkgPath), binRel);

async function main() {
  console.log('[preview] Synchronizing Notion Daily Deploy Publications (private local preview)...');
  const result = await syncPreviewFromNotion({ force: false });
  if (result.diagnostics.notionConnectivity === 'connected') {
    console.log(
      `[preview] Connected (${result.diagnostics.counts.totalRetrieved} retrieved, ${result.entries.length} visible in preview, ${result.diagnostics.counts.syntheticHidden} synthetic hidden).`,
    );
  } else {
    console.warn(`[preview] Notion sync error: ${result.diagnostics.error}`);
    console.warn('[preview] Starting dev server anyway so diagnostic error is visible at http://127.0.0.1:4321/preview/');
  }

  const extraArgs = process.argv.slice(2);
  const child = spawn(process.execPath, [ASTRO_BIN, 'dev', '--host', '127.0.0.1', ...extraArgs], {
    stdio: 'inherit',
    env: {
      ...process.env,
      DAILY_DEPLOY_PREVIEW: 'true',
      ASTRO_TELEMETRY_DISABLED: '1',
    },
  });

  child.on('exit', (code) => process.exit(code ?? 0));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
