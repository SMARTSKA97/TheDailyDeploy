/**
 * Resolves runtime environment bindings across Cloudflare Workers (`cloudflare:workers`)
 * and Node.js (`process.env`), avoiding deprecated `Astro.locals.runtime.env`.
 */
export async function getRuntimeEnv(): Promise<Record<string, string | undefined>> {
  const base: Record<string, string | undefined> = { ...(process.env || {}) };
  try {
    const cf = await import('cloudflare:workers');
    if (cf && cf.env && typeof cf.env === 'object') {
      for (const [k, v] of Object.entries(cf.env as Record<string, unknown>)) {
        if (typeof v === 'string' && !base[k]) {
          base[k] = v;
        }
      }
    }
  } catch {
    // Not running inside Cloudflare Workers (e.g. Node test runner)
  }
  return base;
}

export async function getStudioMediaBucket(): Promise<any | null> {
  try {
    const cf = await import('cloudflare:workers');
    const bucket = (cf?.env as Record<string, any> | undefined)?.STUDIO_MEDIA_BUCKET;
    if (bucket && typeof bucket.put === 'function' && typeof bucket.get === 'function') {
      return bucket;
    }
  } catch {
    // Not running inside Cloudflare Workers
  }
  return null;
}
