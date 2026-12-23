import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedPublicPath,
  normalizePageKey,
  toSafeCsvCell,
  channelFor,
} from '../src/lib/traffic/attribution.ts';
import { recordVisitorEvent, buildTrafficReport } from '../src/lib/traffic/service.ts';

function createMockNeonDb() {
  const executed = [];
  return {
    executed,
    async query(text, params = []) {
      executed.push({ text, params });
      if (text.includes("kind = 'lifetime'")) return { rows: [{ hits: 25, starts: 12, browsers: 9 }], rowCount: 1 };
      if (text.includes("kind = 'active'")) return { rows: [{ total: 2 }], rowCount: 1 };
      if (text.includes('COALESCE(SUM(hits)')) return { rows: [{ hits: 10, starts: 5, browsers: 4 }], rowCount: 1 };
      return {
        rows: [
          { hour: new Date().toISOString().slice(0, 13), kind: 'page', label: '/', hits: 15, starts: 7, browsers: 6 },
          { hour: new Date().toISOString().slice(0, 13), kind: 'country', label: 'IN', hits: 8, starts: 0, browsers: 0 },
          { hour: new Date().toISOString().slice(0, 13), kind: 'country', label: 'US', hits: 2, starts: 0, browsers: 0 },
        ],
        rowCount: 3,
      };
    },
    async batch(statements) {
      for (const s of statements) executed.push(s);
      return statements.map(() => ({ rows: [], rowCount: 1 }));
    },
  };
}

test('traffic attribution normalizes and allowlists public paths only', () => {
  assert.equal(normalizePageKey('/projects/daily-deploy-web/?utm_source=github#top'), '/projects/daily-deploy-web');
  assert.equal(normalizePageKey(''), '/');
  assert.equal(normalizePageKey('/'), '/');
  assert.equal(isAllowedPublicPath('/'), true);
  assert.equal(isAllowedPublicPath('/projects/daily-deploy-web'), true);
  assert.equal(isAllowedPublicPath('/journal/static-astro-foundation'), true);
  assert.equal(isAllowedPublicPath('/studio/analytics'), false);
  assert.equal(isAllowedPublicPath('/preview/draft-post'), false);
  assert.equal(isAllowedPublicPath('/api/visitors/report'), false);
  assert.equal(isAllowedPublicPath('/projects/../studio'), false);
});

test('traffic attribution maps sources to channels and neutralizes CSV formulas', () => {
  assert.equal(channelFor('LinkedIn'), 'Social');
  assert.equal(channelFor('Google'), 'Search');
  assert.equal(channelFor('GitHub'), 'Referral');
  assert.equal(channelFor('Direct'), 'Direct');
  assert.equal(toSafeCsvCell('=SUM(A1)'), `"'=SUM(A1)"`);
  assert.equal(toSafeCsvCell('normal "value"'), '"normal ""value"""');
});

test('recordVisitorEvent respects GPC/DNT, blocks private paths, and writes aggregates', async () => {
  const db = createMockNeonDb();
  const gpcReq = new Request('https://example.org/api/visitors/event', {
    method: 'POST',
    headers: { origin: 'https://example.org', 'user-agent': 'Mozilla/5.0', 'sec-gpc': '1', 'x-dd-kind': 'view', 'x-dd-page': '/' },
  });
  const gpcRes = await recordVisitorEvent(gpcReq, db);
  assert.equal(gpcRes.status, 204);
  assert.equal(gpcRes.skipped, true);
  assert.equal(db.executed.length, 0);

  const badReq = new Request('https://example.org/api/visitors/event', {
    method: 'POST',
    headers: { origin: 'https://example.org', 'user-agent': 'Mozilla/5.0', 'x-dd-kind': 'view', 'x-dd-page': '/studio/analytics' },
  });
  assert.equal((await recordVisitorEvent(badReq, db)).status, 400);

  const okReq = new Request('https://example.org/api/visitors/event', {
    method: 'POST',
    headers: { origin: 'https://example.org', 'user-agent': 'Chrome', 'x-dd-kind': 'view', 'x-dd-page': '/', 'x-dd-first': '1', 'x-dd-session': '1' },
  });
  assert.equal((await recordVisitorEvent(okReq, db)).status, 204);
  assert.ok(db.executed.length > 2);
});

test('buildTrafficReport computes previous-period deltas and groups small countries', async () => {
  const report = await buildTrafficReport(createMockNeonDb(), 30);
  assert.equal(report.available, true);
  assert.equal(report.totals.views, 15);
  assert.equal(report.deltas.views, 50);
  assert.equal(report.activeBrowsers, 2);
  assert.deepEqual(report.countries, [['IN', 8], ['Other (<5)', 2]]);
});

test('buildTrafficReport honors explicit historical start and end dates', async () => {
  const report = await buildTrafficReport(createMockNeonDb(), {
    startDate: '2026-11-01',
    endDate: '2026-11-07',
  });
  assert.equal(report.startDate, '2026-11-01');
  assert.equal(report.endDate, '2026-11-07');
  assert.equal(report.previousStartDate, '2026-10-25');
  assert.equal(report.series.length, 7);
});

test('buildTrafficReport supports hourly granularity for ranges up to 7 days', async () => {
  const report = await buildTrafficReport(createMockNeonDb(), {
    days: 1,
    hourly: true,
  });
  assert.equal(report.granularity, 'hourly');
  assert.equal(report.series.length, 24);
});
