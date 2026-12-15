import crypto from 'node:crypto';

export type AuthProviderKind = 'cloudflare-access' | 'lifeos-sso' | 'local-dev';

export interface StudioSession {
  authenticated: boolean;
  provider: AuthProviderKind | null;
  email: string | null;
  csrfToken: string | null;
  reason?: string;
}

export interface StudioAuthProvider {
  readonly kind: AuthProviderKind;
  authenticate(request: Request, env: Record<string, string | undefined>): Promise<StudioSession>;
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

// Ephemeral per-process CSPRNG secret for localhost-only dev sessions (lazy so workerd global scope stays pure)
let _ephemeralDevSecret: Buffer | null = null;
function getEphemeralDevSecret(): Buffer {
  if (!_ephemeralDevSecret) {
    _ephemeralDevSecret = crypto.randomBytes(32);
  }
  return _ephemeralDevSecret;
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      // Fail closed on malformed percent-encoding instead of throwing URIError
    }
  }
  return out;
}

function signDevPayload(payloadB64: string): string {
  return crypto.createHmac('sha256', getEphemeralDevSecret()).update(payloadB64).digest('base64url');
}

export function createLocalDevSessionCookie(email = 'local-admin@localhost'): {
  sessionValue: string;
  csrfToken: string;
} {
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const payload = {
    email,
    csrf: csrfToken,
    exp: Date.now() + 12 * 60 * 60 * 1000, // 12 hours
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signDevPayload(payloadB64);
  return {
    sessionValue: `${payloadB64}.${sig}`,
    csrfToken,
  };
}

export function verifyLocalDevSessionCookie(cookieVal: string | undefined): {
  valid: boolean;
  email?: string;
  csrfToken?: string;
} {
  if (!cookieVal) return { valid: false };
  const parts = cookieVal.split('.');
  if (parts.length !== 2) return { valid: false };
  const [payloadB64, sig] = parts;
  const expected = signDevPayload(payloadB64);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { valid: false };
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp || !parsed.email || !parsed.csrf) {
      return { valid: false };
    }
    return { valid: true, email: parsed.email, csrfToken: parsed.csrf };
  } catch {
    return { valid: false };
  }
}

export function isLocalhostRequest(request: Request): boolean {
  try {
    const url = new URL(request.url);
    return LOCAL_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Validates Cloudflare Access JWT header when CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD are configured.
 */
const jwksCache = new Map<string, { keys: JsonWebKey[]; fetchedAt: number }>();

function base64UrlToUint8Array(b64u: string): Uint8Array {
  const pad = '='.repeat((4 - (b64u.length % 4)) % 4);
  const b64 = (b64u + pad).replaceAll('-', '+').replaceAll('_', '/');
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

async function fetchAccessJwks(teamDomain, forceRefresh = false): Promise<JsonWebKey[]> {
  const cached = jwksCache.get(teamDomain);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < 3600_000) {
    return cached.keys;
  }
  const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Cloudflare Access JWKS (${res.status})`);
  }
  const data = (await res.json()) as { keys?: JsonWebKey[] };
  const keys = data.keys || [];
  jwksCache.set(teamDomain, { keys, fetchedAt: Date.now() });
  return keys;
}

export const cloudflareAccessProvider: StudioAuthProvider = {
  kind: 'cloudflare-access',
  async authenticate(request, env) {
    const teamDomain = env.CF_ACCESS_TEAM_DOMAIN?.trim();
    const audience = env.CF_ACCESS_AUD?.trim();
    const adminEmail = env.STUDIO_ADMIN_EMAIL?.trim().toLowerCase();
    const isProd = import.meta.env?.PROD === true || env.NODE_ENV === 'production';

    if (isProd && !adminEmail) {
      return {
        authenticated: false,
        provider: 'cloudflare-access',
        email: null,
        csrfToken: null,
        reason: 'Missing STUDIO_ADMIN_EMAIL allowlist configuration',
      };
    }

    const jwt = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!teamDomain || !audience || !jwt) {
      return {
        authenticated: false,
        provider: 'cloudflare-access',
        email: null,
        csrfToken: null,
        reason: 'Missing Cloudflare Access assertion or configuration',
      };
    }

    try {
      const parts = jwt.split('.');
      if (parts.length !== 3) throw new Error('Malformed JWT');
      const [headerB64, payloadB64, sigB64] = parts;
      const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
        kid?: string;
        alg?: string;
      };
      const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
        aud?: string[];
        iss?: string;
        exp?: number;
        nbf?: number;
        email?: string;
      };

      if (header.alg !== 'RS256') throw new Error('Unsupported JWT algorithm');
      if (payload.iss !== `https://${teamDomain}`) throw new Error('Invalid issuer');
      if (!Array.isArray(payload.aud) || !payload.aud.includes(audience)) throw new Error('Invalid audience');
      const nowSec = Date.now() / 1000;
      if (!payload.exp || nowSec >= payload.exp) throw new Error('Token expired');
      if (typeof payload.nbf === 'number' && nowSec + 60 < payload.nbf) throw new Error('Token not yet valid');

      let keys = await fetchAccessJwks(teamDomain, false);
      let jwk = keys.find((k: any) => k.kid === header.kid);
      if (!jwk) {
        keys = await fetchAccessJwks(teamDomain, true);
        jwk = keys.find((k: any) => k.kid === header.kid);
      }
      if (!jwk) throw new Error('Signing key not found');

      const cryptoKey = await crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify'],
      );
      const verified = await crypto.subtle.verify(
        'RSASSA-PKCS1-v1_5',
        cryptoKey,
        base64UrlToUint8Array(sigB64),
        new TextEncoder().encode(`${headerB64}.${payloadB64}`),
      );
      if (!verified) throw new Error('Invalid JWT signature');

      const email = (payload.email || '').toLowerCase();
      if (adminEmail && email !== adminEmail) {
        return {
          authenticated: false,
          provider: 'cloudflare-access',
          email: null,
          csrfToken: null,
          reason: 'Authenticated user is not the authorized Studio administrator',
        };
      }

      const csrfToken = crypto.createHash('sha256').update(jwt).digest('base64url').slice(0, 32);
      return {
        authenticated: true,
        provider: 'cloudflare-access',
        email: email || 'cf-access-admin',
        csrfToken,
      };
    } catch (err) {
      return {
        authenticated: false,
        provider: 'cloudflare-access',
        email: null,
        csrfToken: null,
        reason: err instanceof Error ? err.message : 'Cloudflare Access verification failed',
      };
    }
  },
};

/**
 * Localhost-only development auth provider. Never active in production builds or non-localhost requests.
 */
export const localDevAuthProvider: StudioAuthProvider = {
  kind: 'local-dev',
  async authenticate(request, env) {
    const isProd = import.meta.env?.PROD === true || env.NODE_ENV === 'production';
    const isDev = import.meta.env?.DEV === true || env.STUDIO_LOCAL_DEV === 'true' || env.DAILY_DEPLOY_PREVIEW === 'true';
    if (isProd || !isDev || !isLocalhostRequest(request)) {
      return {
        authenticated: false,
        provider: 'local-dev',
        email: null,
        csrfToken: null,
        reason: 'Local dev session is disabled outside localhost development',
      };
    }

    const cookies = parseCookies(request.headers.get('cookie'));
    const verified = verifyLocalDevSessionCookie(cookies['dd_studio_session']);
    if (!verified.valid || !verified.email || !verified.csrfToken) {
      return {
        authenticated: false,
        provider: 'local-dev',
        email: null,
        csrfToken: null,
        reason: 'No active local Studio session',
      };
    }

    return {
      authenticated: true,
      provider: 'local-dev',
      email: verified.email,
      csrfToken: verified.csrfToken,
    };
  },
};

/**
 * Evaluates authentication across configured providers (default-deny).
 */
export async function authenticateStudioRequest(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): Promise<StudioSession> {
  // Check allowed hosts in production if configured
  const allowedHostsRaw = env.STUDIO_ALLOWED_HOSTS?.trim();
  if (allowedHostsRaw) {
    const allowed = new Set(allowedHostsRaw.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));
    const reqHost = new URL(request.url).hostname.toLowerCase();
    if (!allowed.has(reqHost)) {
      return {
        authenticated: false,
        provider: null,
        email: null,
        csrfToken: null,
        reason: `Host "${reqHost}" is not in STUDIO_ALLOWED_HOSTS`,
      };
    }
  }

  // Try Cloudflare Access first if configured
  if (env.CF_ACCESS_TEAM_DOMAIN && env.CF_ACCESS_AUD) {
    return cloudflareAccessProvider.authenticate(request, env);
  }

  // Localhost dev session fallback ONLY in non-production local dev
  return localDevAuthProvider.authenticate(request, env);
}

/**
 * Validates same-origin and CSRF token on state-changing Studio requests.
 */
export function validateCsrf(request: Request, session: StudioSession): { ok: boolean; reason?: string } {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase())) {
    return { ok: true };
  }
  const reqOrigin = new URL(request.url).origin;
  const origin = request.headers.get('origin');
  if (origin && origin !== reqOrigin) {
    return { ok: false, reason: 'Cross-origin state-changing request rejected' };
  }
  const headerToken = request.headers.get('x-studio-csrf');
  if (!session.csrfToken || !headerToken || headerToken !== session.csrfToken) {
    return { ok: false, reason: 'Missing or invalid CSRF token' };
  }
  return { ok: true };
}
