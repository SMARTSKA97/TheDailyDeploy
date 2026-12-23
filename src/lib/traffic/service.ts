import {
  allowedClickLabels,
  campaigns,
  channelFor,
  hosts,
  isAllowedPublicPath,
  media,
  normalizePageKey,
  sources,
} from './attribution.ts';
import type { NeonDbClient } from './db';

const UPSERT_TRAFFIC = `INSERT INTO dailydeploy.traffic (hour, kind, label, hits, starts, browsers)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (kind, hour, label) DO UPDATE SET
  hits = dailydeploy.traffic.hits + EXCLUDED.hits,
  starts = dailydeploy.traffic.starts + EXCLUDED.starts,
  browsers = dailydeploy.traffic.browsers + EXCLUDED.browsers`;

function utcHourStamp(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 13);
}

function utcDateStamp(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

function parseDevice(ua: string): string {
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)) return 'Tablet';
  if (/Mobile|iPhone/i.test(ua)) return 'Mobile';
  return 'Desktop';
}

function parseBrowser(ua: string): string {
  if (/Edg/.test(ua)) return 'Edge';
  if (/Firefox|FxiOS/.test(ua)) return 'Firefox';
  if (/Chrome|CriOS/.test(ua)) return 'Chrome';
  if (/Safari/.test(ua)) return 'Safari';
  return 'Other';
}

function parseSystem(ua: string): string {
  if (/Android/.test(ua)) return 'Android';
  if (/iPhone|iPad/.test(ua)) return 'iOS';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Macintosh/.test(ua)) return 'macOS';
  if (/Linux/.test(ua)) return 'Linux';
  return 'Other';
}

function parseWidthBucket(raw: string | null): string {
  const w = Number(raw);
  if (!(w > 0)) return 'Unknown';
  if (w < 480) return 'Under 480 px';
  if (w < 768) return '480–767 px';
  if (w < 1200) return '768–1199 px';
  if (w < 1920) return '1200–1919 px';
  return '1920 px and up';
}

export interface EventRecordResult {
  status: number;
  skipped?: boolean;
}

export async function recordVisitorEvent(
  request: Request,
  db: NeonDbClient | null
): Promise<EventRecordResult> {
  if (request.method !== 'POST') return { status: 405 };
  const origin = request.headers.get('origin');
  const reqOrigin = new URL(request.url).origin;
  if (origin && origin !== reqOrigin) return { status: 403 };

  const ua = request.headers.get('user-agent') || '';
  if (
    !ua ||
    /bot|crawler|spider|preview|headless/i.test(ua) ||
    request.headers.get('sec-gpc') === '1' ||
    request.headers.get('dnt') === '1'
  ) {
    return { status: 204, skipped: true };
  }

  const kind = request.headers.get('x-dd-kind') || '';
  const path = normalizePageKey(request.headers.get('x-dd-page'));
  if (!isAllowedPublicPath(path)) return { status: 400 };
  if (!db) return { status: 503 };

  const hour = utcHourStamp();
  const rawSource = request.headers.get('x-dd-source') || 'Direct';
  const source = (sources as readonly string[]).includes(rawSource) ? rawSource : 'Other';

  if (kind === 'active') {
    const minute = String(Math.floor(Date.now() / 60000));
    const cutoff = String(Math.floor(Date.now() / 60000) - 5);
    await db.batch([
      { text: UPSERT_TRAFFIC, params: [minute, 'active', 'pulse', 1, 0, 0] },
      { text: `DELETE FROM dailydeploy.traffic WHERE kind = 'active' AND hour < $1`, params: [cutoff] },
    ]);
    return { status: 204 };
  }

  if (kind === 'engagement') {
    const seconds = Number(request.headers.get('x-dd-seconds'));
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600) return { status: 400 };
    const sample = request.headers.get('x-dd-sample') === '1' ? 1 : 0;
    const sessionSample = request.headers.get('x-dd-session-sample') === '1' ? 1 : 0;
    await db.batch([
      { text: UPSERT_TRAFFIC, params: [hour, 'engagement', 'visible', seconds, sample, 0] },
      { text: UPSERT_TRAFFIC, params: [hour, 'sourceTime', source, seconds, sample, 0] },
      { text: UPSERT_TRAFFIC, params: [hour, 'pageTime', path, seconds, sample, 0] },
      { text: UPSERT_TRAFFIC, params: [hour, 'sessionTime', 'visible', seconds, sessionSample, 0] },
    ]);
    return { status: 204 };
  }

  if (kind === 'click') {
    const label = request.headers.get('x-dd-label') || '';
    if (!(allowedClickLabels as readonly string[]).includes(label)) return { status: 400 };
    await db.batch([
      { text: UPSERT_TRAFFIC, params: [hour, 'click', label, 1, 0, 0] },
      { text: UPSERT_TRAFFIC, params: [hour, 'sourceClick', `${source} · ${label}`, 1, 0, 0] },
    ]);
    return { status: 204 };
  }

  if (kind !== 'view') return { status: 400 };

  const first = request.headers.get('x-dd-first') === '1' ? 1 : 0;
  const session = request.headers.get('x-dd-session') === '1' ? 1 : 0;

  const writes: Array<{ text: string; params: unknown[] }> = [
    { text: UPSERT_TRAFFIC, params: ['all', 'lifetime', 'site', 1, session, first] },
    { text: UPSERT_TRAFFIC, params: [hour, 'page', path, 1, session, first] },
  ];

  if (session) {
    const rawMedium = request.headers.get('x-dd-medium') || '';
    const medium = rawMedium
      ? (media as readonly string[]).includes(rawMedium) ? rawMedium : 'other'
      : 'Untagged';
    const rawCampaign = request.headers.get('x-dd-campaign') || '';
    const campaign = rawCampaign
      ? (campaigns as readonly string[]).includes(rawCampaign) ? rawCampaign : 'other'
      : 'Untagged';
    const rawRef = request.headers.get('x-dd-referrer') || '';
    const refHost = (hosts as readonly string[]).includes(rawRef) ? rawRef : 'Unknown or internal';
    const country = /^[A-Z]{2}$/.test(request.headers.get('cf-ipcountry') || '')
      ? (request.headers.get('cf-ipcountry') as string)
      : 'Other';

    const dims: Array<[string, string]> = [
      ['channel', channelFor(source)],
      ['device', parseDevice(ua)],
      ['source', source],
      ['browser', parseBrowser(ua)],
      ['system', parseSystem(ua)],
      ['width', parseWidthBucket(request.headers.get('x-dd-width'))],
      ['country', country],
      ['medium', medium],
      ['campaign', campaign],
      ['referrer', refHost],
      ['landing', path],
    ];
    for (const [k, label] of dims) {
      writes.push({ text: UPSERT_TRAFFIC, params: [hour, k, label, 1, 0, 0] });
    }
  }

  await db.batch(writes);
  return { status: 204 };
}

export interface TrafficReportPayload {
  available: boolean;
  granularity: 'daily' | 'hourly';
  startDate: string;
  endDate: string;
  previousStartDate: string;
  activeBrowsers: number;
  totals: { visitors: number; sessions: number; views: number };
  previousTotals: { visitors: number; sessions: number; views: number };
  deltas: { visitors: number | null; sessions: number | null; views: number | null };
  lifetime: { visitors: number; sessions: number; views: number };
  series: Array<{ date: string; visitors: number; sessions: number; views: number }>;
  pages: Array<{ path: string; views: number; sessions: number }>;
  channels: Array<[string, number]>;
  devices: Array<[string, number]>;
  sources: Array<[string, number]>;
  browsers: Array<[string, number]>;
  systems: Array<[string, number]>;
  widths: Array<[string, number]>;
  countries: Array<[string, number]>;
  clicks: Array<[string, number]>;
  averageVisibleSeconds: number | null;
  averageSessionSeconds: number | null;
  measuredSessions: number;
  milestones: Array<{ threshold: number; reached: boolean; date: string | null }>;
}

const MILESTONE_THRESHOLDS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

export interface TrafficReportOptions {
  days?: number;
  startDate?: string | null;
  endDate?: string | null;
  hourly?: boolean;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseValidDate(raw: string | null | undefined): string | null {
  if (!raw || !DATE_RE.test(raw)) return null;
  const ms = Date.parse(`${raw}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10) === raw ? raw : null;
}

export async function buildTrafficReport(
  db: NeonDbClient | null,
  options: number | TrafficReportOptions = 30
): Promise<TrafficReportPayload> {
  const opts: TrafficReportOptions = typeof options === 'number' ? { days: options } : options;
  const explicitStart = parseValidDate(opts.startDate);
  const explicitEnd = parseValidDate(opts.endDate);

  let startDate: string;
  let endDate: string;
  let days: number;

  if (explicitStart && explicitEnd && explicitStart <= explicitEnd) {
    const span = Math.round((Date.parse(`${explicitEnd}T00:00:00Z`) - Date.parse(`${explicitStart}T00:00:00Z`)) / 86400000) + 1;
    days = Math.min(365, Math.max(1, span));
    endDate = explicitEnd;
    const clampedStart = new Date(`${endDate}T00:00:00Z`);
    clampedStart.setUTCDate(clampedStart.getUTCDate() - (days - 1));
    startDate = clampedStart.toISOString().slice(0, 10);
  } else {
    const daysParam = opts.days ?? 30;
    days = Math.min(365, Math.max(1, Number.isFinite(daysParam) ? Math.floor(daysParam) : 30));
    endDate = utcDateStamp();
    const startDt = new Date(`${endDate}T00:00:00Z`);
    startDt.setUTCDate(startDt.getUTCDate() - (days - 1));
    startDate = startDt.toISOString().slice(0, 10);
  }

  const prevEndDt = new Date(`${startDate}T00:00:00Z`);
  prevEndDt.setUTCDate(prevEndDt.getUTCDate() - 1);
  const prevStartDt = new Date(prevEndDt);
  prevStartDt.setUTCDate(prevStartDt.getUTCDate() - (days - 1));
  const previousStartDate = prevStartDt.toISOString().slice(0, 10);
  const previousEndDate = prevEndDt.toISOString().slice(0, 10);

  const empty: TrafficReportPayload = {
    available: false,
    granularity: opts.hourly && days <= 7 ? 'hourly' : 'daily',
    startDate,
    endDate,
    previousStartDate,
    activeBrowsers: 0,
    totals: { visitors: 0, sessions: 0, views: 0 },
    previousTotals: { visitors: 0, sessions: 0, views: 0 },
    deltas: { visitors: null, sessions: null, views: null },
    lifetime: { visitors: 0, sessions: 0, views: 0 },
    series: [],
    pages: [],
    channels: [],
    devices: [],
    sources: [],
    browsers: [],
    systems: [],
    widths: [],
    countries: [],
    clicks: [],
    averageVisibleSeconds: null,
    averageSessionSeconds: null,
    measuredSessions: 0,
    milestones: MILESTONE_THRESHOLDS.map((t) => ({ threshold: t, reached: false, date: null })),
  };

  if (!db) return empty;

  const startHour = `${startDate}T00`;
  const endHour = `${endDate}T23`;
  const cutoffMinute = String(Math.floor(Date.now() / 60000) - 5);

  const [rowsRes, prevRes, lifetimeRes, activeRes] = await Promise.all([
    db.query<{ hour: string; kind: string; label: string; hits: number; starts: number; browsers: number }>(
      `SELECT hour, kind, label, hits, starts, browsers FROM dailydeploy.traffic
       WHERE kind <> 'active' AND kind <> 'lifetime' AND hour >= $1 AND hour <= $2`,
      [startHour, endHour]
    ),
    db.query<{ hits: number; starts: number; browsers: number }>(
      `SELECT COALESCE(SUM(hits), 0) AS hits, COALESCE(SUM(starts), 0) AS starts, COALESCE(SUM(browsers), 0) AS browsers
       FROM dailydeploy.traffic
       WHERE kind = 'page' AND hour >= $1 AND hour <= $2`,
      [`${previousStartDate}T00`, `${previousEndDate}T23`]
    ),
    db.query<{ hits: number; starts: number; browsers: number }>(
      `SELECT hits, starts, browsers FROM dailydeploy.traffic
       WHERE kind = 'lifetime' AND hour = 'all' AND label = 'site'`
    ),
    db.query<{ total: number }>(
      `SELECT COALESCE(SUM(hits), 0) AS total FROM dailydeploy.traffic
       WHERE kind = 'active' AND hour >= $1`,
      [cutoffMinute]
    ),
  ]);

  const isHourly = Boolean(opts.hourly && days <= 7);
  const byBucket = new Map<string, { visitors: number; sessions: number; views: number }>();
  if (isHourly) {
    for (let i = 0; i < days; i++) {
      const d = new Date(`${startDate}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + i);
      const dayStr = d.toISOString().slice(0, 10);
      for (let h = 0; h < 24; h++) {
        byBucket.set(`${dayStr}T${String(h).padStart(2, '0')}`, { visitors: 0, sessions: 0, views: 0 });
      }
    }
  } else {
    for (let i = 0; i < days; i++) {
      const d = new Date(`${startDate}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + i);
      byBucket.set(d.toISOString().slice(0, 10), { visitors: 0, sessions: 0, views: 0 });
    }
  }

  const pageMap = new Map<string, { views: number; sessions: number }>();
  const buckets = new Map<string, Map<string, number>>();
  const addBucket = (kind: string, label: string, hits: number) => {
    let m = buckets.get(kind);
    if (!m) {
      m = new Map();
      buckets.set(kind, m);
    }
    m.set(label, (m.get(label) || 0) + hits);
  };

  let visSeconds = 0;
  let visSamples = 0;
  let sesSeconds = 0;
  let sesSamples = 0;
  let totalViews = 0;
  let totalSessions = 0;
  let totalVisitors = 0;

  for (const row of rowsRes.rows) {
    if (row.kind === 'page') {
      const bucketKey = isHourly ? row.hour.slice(0, 13) : row.hour.slice(0, 10);
      const bucket = byBucket.get(bucketKey);
      if (bucket) {
        bucket.views += row.hits;
        bucket.sessions += row.starts;
        bucket.visitors += row.browsers;
      }
      totalViews += row.hits;
      totalSessions += row.starts;
      totalVisitors += row.browsers;
      const pm = pageMap.get(row.label) || { views: 0, sessions: 0 };
      pm.views += row.hits;
      pm.sessions += row.starts;
      pageMap.set(row.label, pm);
    } else if (row.kind === 'engagement' && row.label === 'visible') {
      visSeconds += row.hits;
      visSamples += row.starts;
    } else if (row.kind === 'sessionTime' && row.label === 'visible') {
      sesSeconds += row.hits;
      sesSamples += row.starts;
    } else {
      addBucket(row.kind, row.label, row.hits);
    }
  }

  const sortedBucket = (kind: string, minCount = 1): Array<[string, number]> => {
    const m = buckets.get(kind);
    if (!m) return [];
    const entries = [...m.entries()].sort((a, b) => b[1] - a[1]);
    if (minCount <= 1) return entries;
    const kept: Array<[string, number]> = [];
    let grouped = 0;
    for (const [k, v] of entries) {
      if (v >= minCount) kept.push([k, v]);
      else grouped += v;
    }
    if (grouped > 0) kept.push(['Other (<5)', grouped]);
    return kept;
  };

  const lt = lifetimeRes.rows[0] || { hits: 0, starts: 0, browsers: 0 };
  const pr = prevRes.rows[0] || { hits: 0, starts: 0, browsers: 0 };
  const pctDelta = (cur: number, prev: number): number | null =>
    prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null;

  const seriesRows = [...byBucket.entries()].map(([date, v]) => ({ date, ...v }));
  const cumulativeSum = seriesRows.reduce((sum, r) => sum + r.views, 0);
  const milestoneDates = new Map<number, string>();
  if (cumulativeSum >= lt.hits && lt.hits > 0) {
    let running = 0;
    for (const r of seriesRows) {
      running += r.views;
      for (const threshold of MILESTONE_THRESHOLDS) {
        if (!milestoneDates.has(threshold) && running >= threshold) {
          milestoneDates.set(threshold, r.date.slice(0, 10));
        }
      }
    }
  }

  return {
    available: true,
    granularity: isHourly ? 'hourly' : 'daily',
    startDate,
    endDate,
    previousStartDate,
    activeBrowsers: activeRes.rows[0]?.total || 0,
    totals: { visitors: totalVisitors, sessions: totalSessions, views: totalViews },
    previousTotals: { visitors: pr.browsers, sessions: pr.starts, views: pr.hits },
    deltas: {
      visitors: pctDelta(totalVisitors, pr.browsers),
      sessions: pctDelta(totalSessions, pr.starts),
      views: pctDelta(totalViews, pr.hits),
    },
    lifetime: { visitors: lt.browsers, sessions: lt.starts, views: lt.hits },
    series: seriesRows,
    pages: [...pageMap.entries()]
      .map(([path, v]) => ({ path, ...v }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 50),
    channels: sortedBucket('channel'),
    devices: sortedBucket('device'),
    sources: sortedBucket('source'),
    browsers: sortedBucket('browser'),
    systems: sortedBucket('system'),
    widths: sortedBucket('width'),
    countries: sortedBucket('country', 5),
    clicks: sortedBucket('click'),
    averageVisibleSeconds: visSamples > 0 ? Math.round(visSeconds / visSamples) : null,
    averageSessionSeconds: sesSamples > 0 ? Math.round(sesSeconds / sesSamples) : null,
    measuredSessions: sesSamples,
    milestones: MILESTONE_THRESHOLDS.map((threshold) => ({
      threshold,
      reached: lt.hits >= threshold,
      date: milestoneDates.get(threshold) ?? null,
    })),
  };
}
