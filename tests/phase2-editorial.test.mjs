import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getKolkataWeekWindow, isInKolkataWeek } from '../src/lib/studio/week-helpers.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const CF_ASSETS_DIR = path.join(ROOT_DIR, '.cloudflare', 'output', 'v1', 'workers', 'default', 'assets');
const RAW_DIST_DIR = path.join(ROOT_DIR, 'dist');
const DIST_DIR = fs.existsSync(CF_ASSETS_DIR)
  ? CF_ASSETS_DIR
  : fs.existsSync(path.join(RAW_DIST_DIR, 'client'))
    ? path.join(RAW_DIST_DIR, 'client')
    : RAW_DIST_DIR;

test('DD-13: getKolkataWeekWindow and isInKolkataWeek enforce Asia/Kolkata +05:30 week boundaries', () => {
  const win = getKolkataWeekWindow('2026-12-14');
  assert.equal(win.weekStart, '2026-12-14');
  assert.equal(win.weekEnd, '2026-12-20');

  // 2026-12-13T18:30:00Z === 2026-12-14T00:00:00+05:30 (start of Monday in IST)
  assert.equal(isInKolkataWeek('2026-12-13T18:30:00Z', win), true);
  // 1 second earlier belongs to previous week
  assert.equal(isInKolkataWeek('2026-12-13T18:29:59Z', win), false);
  // 2026-12-20T23:59:59+05:30 is Sunday night IST (inside week)
  assert.equal(isInKolkataWeek('2026-12-20T23:59:59+05:30', win), true);
  // 2026-12-21T00:00:00+05:30 is next Monday IST (outside week)
  assert.equal(isInKolkataWeek('2026-12-21T00:00:00+05:30', win), false);
});

test('DD-14: built rss.xml has unique links and at most 50 items', () => {
  const rss = fs.readFileSync(path.join(DIST_DIR, 'rss.xml'), 'utf8');
  const links = [...rss.matchAll(/<link>(.*?)<\/link>/g)].map((m) => m[1]);
  // First <link> is the channel link; remaining are item links
  const itemLinks = links.slice(1);
  assert.ok(itemLinks.length > 0 && itemLinks.length <= 50, `Expected 1..50 RSS items, found ${itemLinks.length}`);
  assert.equal(new Set(itemLinks).size, itemLinks.length, 'RSS item links must be unique');
});
