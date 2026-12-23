import { resolveNotionCredentials } from '../publishing/notion-credentials.mjs';
import { loadManifest } from '../publishing/manifest.mjs';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';

const DB_NAMES = [
  'Projects',
  'Development Journal',
  'Engineering Stories',
  'Content Calendar',
  'Daily Deploy Publications',
  'Media Library',
  'Analytics',
] as const;

export type NotionDbName = (typeof DB_NAMES)[number];

export interface StudioSnapshot {
  connected: boolean;
  credentialSource: string;
  lastSyncedAt: string;
  error: string | null;
  databases: Partial<Record<NotionDbName, string>>;
  projects: any[];
  journal: any[];
  stories: any[];
  calendar: any[];
  publications: any[];
  media: any[];
  analytics: any[];
  rehearsal: {
    calendar: any[];
    publications: any[];
    media: any[];
  };
  weeklyReports: Array<{
    pageId: string;
    title: string;
    synthetic: boolean;
    report: Record<string, any>;
  }>;
  metrics: {
    upcoming7Days: number;
    draftsNeedingReview: number;
    claimsNeedingConfirmation: number;
    approvedContent: number;
    scheduledSocial: number;
    websiteCandidates: number;
    publishedContent: number;
    missingMedia: number;
    failedOperations: number;
    estimatedWeeksOfContent: number;
    projectStoryCounts: Record<string, number>;
    backlogByPlatform: Record<string, number>;
    manifestPublishedCount: number;
  };
}

let cachedSnapshot: { data: StudioSnapshot; fetchedAt: number } | null = null;
let inFlightSnapshot: Promise<StudioSnapshot> | null = null;
let cachedDbMap: { parentPageId: string; map: Partial<Record<NotionDbName, string>>; fetchedAt: number } | null = null;
const CACHE_TTL_MS = 60_000;
const DB_MAP_TTL_MS = 10 * 60_000;

async function notionFetch(token: string, endpoint: string, init: RequestInit = {}, attempt = 0): Promise<any> {
  const res = await fetch(`${NOTION_API_BASE}${endpoint}`, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(10_000),
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  if ((res.status === 429 || res.status >= 500) && attempt < 3) {
    const retryAfter = Number(res.headers.get('retry-after') || '0');
    const delayMs = retryAfter > 0 ? Math.min(retryAfter * 1000, 8000) : 250 * 2 ** attempt;
    await new Promise((r) => setTimeout(r, delayMs));
    return notionFetch(token, endpoint, init, attempt + 1);
  }
  if (!res.ok) {
    throw new Error(`Notion API ${endpoint} failed (${res.status})`);
  }
  return res.json();
}

async function discoverAllDatabases(token: string, parentPageId: string, forceRefresh = false): Promise<Partial<Record<NotionDbName, string>>> {
  if (!forceRefresh && cachedDbMap && cachedDbMap.parentPageId === parentPageId && Date.now() - cachedDbMap.fetchedAt < DB_MAP_TTL_MS) {
    return cachedDbMap.map;
  }
  const map: Partial<Record<NotionDbName, string>> = {};
  let cursor: string | undefined;
  do {
    const qs = cursor ? `?page_size=100&start_cursor=${encodeURIComponent(cursor)}` : '?page_size=100';
    const data = await notionFetch(token, `/blocks/${parentPageId}/children${qs}`, { method: 'GET' });
    for (const block of data.results || []) {
      const title = block.child_database?.title;
      if (block.type === 'child_database' && title && (DB_NAMES as readonly string[]).includes(title)) {
        map[title as NotionDbName] = block.id;
      }
    }
    cursor = data.has_more ? data.next_cursor : undefined;
  } while (cursor);
  cachedDbMap = { parentPageId, map, fetchedAt: Date.now() };
  return map;
}

async function queryDatabase(token: string, dbId: string): Promise<any[]> {
  const rows: any[] = [];
  let startCursor: string | undefined;
  do {
    const data = await notionFetch(token, `/databases/${dbId}/query`, {
      method: 'POST',
      body: JSON.stringify({
        page_size: 100,
        ...(startCursor ? { start_cursor: startCursor } : {}),
      }),
    });
    rows.push(...(data.results || []));
    startCursor = data.has_more ? data.next_cursor : undefined;
  } while (startCursor);
  return rows;
}

function getTitle(props: any): string {
  return (props?.['Name']?.title || []).map((t: any) => t.plain_text || '').join('').trim();
}
function getText(props: any, key: string): string {
  return (props?.[key]?.rich_text || []).map((t: any) => t.plain_text || '').join('');
}
function getSelect(props: any, key: string): string | null {
  return props?.[key]?.select?.name ?? null;
}
function getCheck(props: any, key: string): boolean {
  return Boolean(props?.[key]?.checkbox);
}
function getNum(props: any, key: string): number | null {
  return typeof props?.[key]?.number === 'number' ? props[key].number : null;
}
function getDate(props: any, key: string): string | null {
  return props?.[key]?.date?.start ?? null;
}
function getRelIds(props: any, key: string): string[] {
  return (props?.[key]?.relation || []).map((r: any) => r.id).filter(Boolean);
}

export interface NotionFileAttachment {
  property: string;
  name: string;
  kind: 'file' | 'external';
  url: string;
  expiryTime: string | null;
}

function getFileAttachments(props: any): NotionFileAttachment[] {
  const out: NotionFileAttachment[] = [];
  if (!props || typeof props !== 'object') return out;
  for (const [propName, propVal] of Object.entries(props as Record<string, any>)) {
    if (propVal?.type !== 'files' || !Array.isArray(propVal.files)) continue;
    for (const f of propVal.files) {
      if (f?.type === 'file' && typeof f?.file?.url === 'string') {
        out.push({
          property: propName,
          name: String(f.name || 'attachment'),
          kind: 'file',
          url: f.file.url,
          expiryTime: typeof f.file.expiry_time === 'string' ? f.file.expiry_time : null,
        });
      } else if (f?.type === 'external' && typeof f?.external?.url === 'string') {
        out.push({
          property: propName,
          name: String(f.name || 'attachment'),
          kind: 'external',
          url: f.external.url,
          expiryTime: null,
        });
      }
    }
  }
  return out;
}

function simplifyPage(page: any) {
  const p = page.properties || {};
  return {
    pageId: page.id,
    lastEdited: page.last_edited_time,
    title: getTitle(p) || '(Untitled)',
    stableId: getText(p, 'Stable ID').trim(),
    revision: getNum(p, 'Revision'),
    approvedRevision: getNum(p, 'Approved Revision'),
    synthetic: getCheck(p, 'Synthetic'),
    status: getSelect(p, 'Status'),
    platform: getSelect(p, 'Platform'),
    publicApproval: getCheck(p, 'Public Approval'),
    slug: getText(p, 'Slug').trim(),
    dueAt: getDate(p, 'Due'),
    developedAt: getDate(p, 'Developed'),
    publishedAt: getDate(p, 'Published'),
    deployedAt: getDate(p, 'Deployed'),
    measuredAt: getDate(p, 'Measured'),
    impressions: getNum(p, 'Impressions'),
    clicks: getNum(p, 'Clicks'),
    assetUrl: p?.['Asset URL']?.url || null,
    alt: getText(p, 'Alt').trim(),
    caption: getText(p, 'Caption').trim(),
    credit: getText(p, 'Credit').trim() || getText(p, 'Provenance').trim(),
    sha256: getText(p, 'SHA256').trim() || getText(p, 'Hash').trim(),
    state: getSelect(p, 'State') || getSelect(p, 'Status'),
    notionAttachments: getFileAttachments(p),
    markdown: getText(p, 'Markdown'),
    notes: getText(p, 'Notes'),
    projectIds: getRelIds(p, 'Project'),
    journalIds: getRelIds(p, 'Journal'),
    storyIds: getRelIds(p, 'Story'),
    mediaIds: getRelIds(p, 'Media'),
    entryIds: getRelIds(p, 'Entry'),
    publicationIds: getRelIds(p, 'Publication'),
  };
}

export async function getStudioSnapshot(options: {
  forceRefresh?: boolean;
  env?: Record<string, string | undefined>;
  devOrigin?: string;
} = {}): Promise<StudioSnapshot> {
  const { forceRefresh = false, env = process.env, devOrigin } = options;

  if (!forceRefresh && cachedSnapshot && Date.now() - cachedSnapshot.fetchedAt < CACHE_TTL_MS) {
    return cachedSnapshot.data;
  }

  if (!forceRefresh && inFlightSnapshot) {
    return inFlightSnapshot;
  }

  const run = (async (): Promise<StudioSnapshot> => {

  const now = new Date();
  const in7DaysMs = now.getTime() + 7 * 24 * 60 * 60 * 1000;
  const manifest = loadManifest();
  const manifestPublishedCount = Object.values(manifest.entries || {}).filter(
    (e: any) => e.status === 'Published',
  ).length;

  const emptyMetrics = {
    upcoming7Days: 0,
    draftsNeedingReview: 0,
    claimsNeedingConfirmation: 0,
    approvedContent: 0,
    scheduledSocial: 0,
    websiteCandidates: 0,
    publishedContent: 0,
    missingMedia: 0,
    failedOperations: 0,
    estimatedWeeksOfContent: 0,
    projectStoryCounts: {},
    backlogByPlatform: {},
    manifestPublishedCount,
  };

  const creds = resolveNotionCredentials({
    allowLocalVault: !(import.meta.env?.PROD === true || env.NODE_ENV === 'production'),
    env,
  });

  if (!creds.token) {
    if (import.meta.env?.DEV && devOrigin && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(devOrigin)) {
      try {
        const bridgeSecret = typeof process !== 'undefined' ? process.env?.DD_DEV_BRIDGE_SECRET : undefined;
        const res = await fetch(`${devOrigin}/__studio/snapshot${forceRefresh ? '?refresh=1' : ''}`, {
          method: forceRefresh ? 'POST' : 'GET',
          headers: bridgeSecret ? { 'X-DD-Bridge-Secret': bridgeSecret } : {},
        });
        if (res.ok) {
          return (await res.json()) as StudioSnapshot;
        }
      } catch {
        // Fall through to explicit error
      }
    }
    return {
      connected: false,
      credentialSource: creds.source,
      lastSyncedAt: now.toISOString(),
      error: creds.diagnosticError || 'NOTION_TOKEN is not configured',
      databases: {},
      projects: [],
      journal: [],
      stories: [],
      calendar: [],
      publications: [],
      media: [],
      analytics: [],
      rehearsal: { calendar: [], publications: [], media: [] },
      weeklyReports: [],
      metrics: emptyMetrics,
    };
  }

  try {
    const parentId = creds.parentPageId;
    const databases: Partial<Record<NotionDbName, string>> = parentId
      ? await discoverAllDatabases(creds.token, parentId)
      : {};

    if (!databases['Daily Deploy Publications'] && creds.publicationsDbId) {
      databases['Daily Deploy Publications'] = creds.publicationsDbId;
    }

    const [projectsRaw, journalRaw, storiesRaw, calendarRaw, publicationsRaw, mediaRaw, analyticsRaw] =
      await Promise.all([
        databases['Projects'] ? queryDatabase(creds.token, databases['Projects']) : Promise.resolve([]),
        databases['Development Journal'] ? queryDatabase(creds.token, databases['Development Journal']) : Promise.resolve([]),
        databases['Engineering Stories'] ? queryDatabase(creds.token, databases['Engineering Stories']) : Promise.resolve([]),
        databases['Content Calendar'] ? queryDatabase(creds.token, databases['Content Calendar']) : Promise.resolve([]),
        databases['Daily Deploy Publications'] ? queryDatabase(creds.token, databases['Daily Deploy Publications']) : Promise.resolve([]),
        databases['Media Library'] ? queryDatabase(creds.token, databases['Media Library']) : Promise.resolve([]),
        databases['Analytics'] ? queryDatabase(creds.token, databases['Analytics']) : Promise.resolve([]),
      ]);

    const filterReal = (rows: any[]) => rows.map(simplifyPage).filter((r) => !r.synthetic);
    const filterSynthetic = (rows: any[]) => rows.map(simplifyPage).filter((r) => r.synthetic);

    const projects = filterReal(projectsRaw);
    const journal = filterReal(journalRaw);
    const stories = filterReal(storiesRaw);
    const calendar = filterReal(calendarRaw);
    const publications = filterReal(publicationsRaw);
    const media = filterReal(mediaRaw);
    const analytics = filterReal(analyticsRaw);

    const rehearsal = {
      calendar: filterSynthetic(calendarRaw),
      publications: filterSynthetic(publicationsRaw),
      media: filterSynthetic(mediaRaw),
    };

    const weeklyReports: StudioSnapshot['weeklyReports'] = [];
    for (const j of [...journal, ...filterSynthetic(journalRaw)]) {
      if (!j.notes || !j.notes.includes('"weekly/v1"')) continue;
      try {
        const parsed = JSON.parse(j.notes);
        if (parsed && parsed.kind === 'weekly/v1') {
          weeklyReports.push({
            pageId: j.pageId,
            title: j.title,
            synthetic: Boolean(j.synthetic || parsed.isolated || parsed.rehearsal),
            report: parsed,
          });
        }
      } catch {
        // Ignore non-JSON notes
      }
    }
    weeklyReports.sort((a, b) => Date.parse(b.report.at || '') - Date.parse(a.report.at || ''));

    // Map project pageId -> name and journal pageId -> project pageId
    const projectMap = new Map(projects.map((p) => [p.pageId, p.title]));
    const journalToProject = new Map(journal.map((j) => [j.pageId, j.projectIds[0]]));

    const projectStoryCounts: Record<string, number> = {};
    for (const s of stories) {
      const projId = journalToProject.get(s.journalIds[0]);
      const projName = (projId && projectMap.get(projId)) || 'Unassigned';
      projectStoryCounts[projName] = (projectStoryCounts[projName] || 0) + 1;
    }

    const backlogByPlatform: Record<string, number> = {};
    let upcoming7Days = 0;
    let draftsNeedingReview = 0;
    let claimsNeedingConfirmation = 0;
    let approvedContent = 0;
    let scheduledSocial = 0;
    let websiteCandidates = 0;
    let publishedContent = 0;
    let missingMedia = 0;
    let failedOperations = 0;

    for (const j of journal) {
      if (j.status === 'Needs Confirmation') claimsNeedingConfirmation++;
    }

    for (const c of calendar) {
      if (c.status === 'Draft' || c.status === 'Needs Review') draftsNeedingReview++;
      if (c.status === 'Needs Confirmation') claimsNeedingConfirmation++;
      if (c.publicApproval) approvedContent++;
      if (c.status === 'Scheduled') scheduledSocial++;
      if (c.status === 'Published') publishedContent++;
      if (c.status === 'Failed') failedOperations++;
      if (c.mediaIds.length === 0) missingMedia++;
      if (c.dueAt) {
        const dueMs = Date.parse(c.dueAt);
        if (dueMs >= now.getTime() && dueMs <= in7DaysMs) upcoming7Days++;
      }
      if (c.status !== 'Published' && c.status !== 'Archived') {
        const plat = c.platform || 'Unassigned';
        backlogByPlatform[plat] = (backlogByPlatform[plat] || 0) + 1;
      }
    }

    for (const p of publications) {
      if (p.status === 'Available to Deploy') websiteCandidates++;
      if (p.status === 'Failed') failedOperations++;
      if (p.status === 'Published') publishedContent++;
    }

    const totalBacklog = Object.values(backlogByPlatform).reduce((a, b) => a + b, 0);
    const estimatedWeeksOfContent = Number((totalBacklog / 7).toFixed(1));

    const snapshot: StudioSnapshot = {
      connected: true,
      credentialSource: creds.source,
      lastSyncedAt: now.toISOString(),
      error: null,
      databases,
      projects,
      journal,
      stories,
      calendar,
      publications,
      media,
      analytics,
      rehearsal,
      weeklyReports,
      metrics: {
        upcoming7Days,
        draftsNeedingReview,
        claimsNeedingConfirmation,
        approvedContent,
        scheduledSocial,
        websiteCandidates,
        publishedContent,
        missingMedia,
        failedOperations,
        estimatedWeeksOfContent,
        projectStoryCounts,
        backlogByPlatform,
        manifestPublishedCount,
      },
    };

    cachedSnapshot = { data: snapshot, fetchedAt: Date.now() };
    return snapshot;
  } catch (err) {
    if (err && cachedSnapshot) {
      return {
        ...cachedSnapshot.data,
        error: `Refresh warning (serving cached snapshot): ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    return {
      connected: false,
      credentialSource: creds.source,
      lastSyncedAt: now.toISOString(),
      error: err instanceof Error ? err.message : String(err),
      databases: {},
      projects: [],
      journal: [],
      stories: [],
      calendar: [],
      publications: [],
      media: [],
      analytics: [],
      rehearsal: { calendar: [], publications: [], media: [] },
      weeklyReports: [],
      metrics: emptyMetrics,
    };
  }
  })();

  if (!forceRefresh) {
    inFlightSnapshot = run;
  }
  try {
    return await run;
  } finally {
    if (inFlightSnapshot === run) {
      inFlightSnapshot = null;
    }
  }
}
