#!/usr/bin/env node
import { syncPreviewFromNotion } from '../src/lib/publishing/preview-sync.mjs';

const args = new Set(process.argv.slice(2));
const force = args.has('--force') || !args.has('--cached');
const includeSynthetic = args.has('--include-synthetic');

async function main() {
  const result = await syncPreviewFromNotion({ force, includeSynthetic });
  console.log(JSON.stringify(result.diagnostics, null, 2));
  if (result.diagnostics.notionConnectivity !== 'connected') {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('preview-sync failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
