import { getRuntimeEnv } from '../studio/env';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface NeonDbClient {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
  batch(statements: Array<{ text: string; params?: unknown[] }>): Promise<QueryResult[]>;
}

const NUMERIC_COLUMNS = new Set([
  'hits',
  'starts',
  'browsers',
  'n',
  'views',
  'visits',
  'sessions',
  'total',
  'seconds',
  'samples',
]);

function normalizeRows<T>(rows: Record<string, unknown>[]): T[] {
  return rows.map((row) => {
    const out: Record<string, unknown> = { ...row };
    for (const key of Object.keys(out)) {
      if (NUMERIC_COLUMNS.has(key) && out[key] != null) {
        out[key] = Number(out[key]);
      }
    }
    return out as T;
  });
}

/**
 * Resolves the Neon Postgres connection URL from server-side runtime environment
 * using `getRuntimeEnv()` (avoids deprecated `locals.runtime.env` in Cloudflare adapter v15).
 */
export async function resolveDatabaseUrl(): Promise<string | null> {
  const env = await getRuntimeEnv();
  const candidate = env.DAILYDEPLOY_DATABASE_URL || env.DATABASE_URL;
  return candidate && candidate.trim() ? candidate.trim() : null;
}

/**
 * Lightweight Neon Serverless HTTP SQL client using standard fetch.
 * Zero extra npm dependencies, works identically in Cloudflare Workers and Node 22+.
 */
export function createNeonHttpClient(connectionUrl: string): NeonDbClient {
  let parsed: URL;
  try {
    parsed = new URL(connectionUrl);
  } catch {
    throw new Error('Invalid Neon Postgres DATABASE_URL');
  }
  if (!parsed.protocol.startsWith('postgres')) {
    throw new Error('Expected postgres:// or postgresql:// connection URL');
  }
  const endpoint = `https://${parsed.hostname}/sql`;

  async function execSingle<T = Record<string, unknown>>(
    text: string,
    params: unknown[] = []
  ): Promise<QueryResult<T>> {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Neon-Connection-String': connectionUrl,
      },
      body: JSON.stringify({ query: text, params }),
    });
    if (!res.ok) {
      throw new Error(`Neon SQL HTTP error: ${res.status}`);
    }
    const payload = (await res.json()) as {
      rows?: Record<string, unknown>[];
      rowCount?: number;
    };
    const rows = Array.isArray(payload.rows) ? payload.rows : [];
    return {
      rows: normalizeRows<T>(rows),
      rowCount: typeof payload.rowCount === 'number' ? payload.rowCount : rows.length,
    };
  }

  return {
    query: execSingle,
    async batch(statements) {
      const results: QueryResult[] = [];
      for (const stmt of statements) {
        results.push(await execSingle(stmt.text, stmt.params ?? []));
      }
      return results;
    },
  };
}

export async function getTrafficDb(): Promise<NeonDbClient | null> {
  const url = await resolveDatabaseUrl();
  if (!url) return null;
  try {
    return createNeonHttpClient(url);
  } catch {
    return null;
  }
}
