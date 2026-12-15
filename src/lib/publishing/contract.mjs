import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import candidateSchema from '../../../contract/candidate.schema.json' with { type: 'json' };
import publicSchema from '../../../contract/public.schema.json' with { type: 'json' };

export const SUPPORTED_CONTRACT_VERSION = '1.0.0';

let _validateCandidateSchema = null;
let _validatePublicSchema = null;

function getCandidateValidator() {
  if (!_validateCandidateSchema) {
    const ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(ajv);
    _validateCandidateSchema = ajv.compile(candidateSchema);
  }
  return _validateCandidateSchema;
}

function getPublicValidator() {
  if (!_validatePublicSchema) {
    const ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(ajv);
    _validatePublicSchema = ajv.compile(publicSchema);
  }
  return _validatePublicSchema;
}

const RFC3339_WITH_OFFSET_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Checks whether a hostname points to localhost, link-local, or private network space.
 * @param {string} hostname
 * @returns {boolean}
 */
export function isPrivateOrLocalHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('::ffff:')
  ) {
    return true;
  }
  // IPv4 private/loopback/link-local/CGNAT/reserved ranges
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }
  return false;
}

/**
 * Validates a media asset URL against contract rules (immutable public HTTPS on reviewed host).
 * @param {string} rawUrl
 * @param {string[] | null} [allowedHosts]
 * @returns {{ valid: boolean, reason?: string }}
 */
export function validateMediaUrl(rawUrl, allowedHosts = null) {
  if (typeof rawUrl !== 'string' || !rawUrl.startsWith('https://')) {
    return { valid: false, reason: 'Media URL must use https://' };
  }
  if (rawUrl.includes('?') || rawUrl.includes('#')) {
    return { valid: false, reason: 'Media URL must not contain query strings or fragments (expiring/signed URLs rejected)' };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: 'Media URL is not a valid URL' };
  }
  if (isPrivateOrLocalHost(parsed.hostname)) {
    return { valid: false, reason: `Media host "${parsed.hostname}" is private or local` };
  }
  if (Array.isArray(allowedHosts) && allowedHosts.length > 0) {
    const normalized = allowedHosts.map((h) => h.toLowerCase().trim()).filter(Boolean);
    if (!normalized.includes(parsed.hostname.toLowerCase())) {
      return { valid: false, reason: `Media host "${parsed.hostname}" is not in reviewed media host allowlist` };
    }
  }
  return { valid: true };
}

/**
 * Validates a publication candidate against candidate.schema.json AND mandatory cross-field/clock rules.
 * @param {unknown} candidate
 * @param {{ now?: Date, allowedMediaHosts?: string[] | null }} [options]
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateCandidate(candidate, options = {}) {
  const errors = [];
  const now = options.now instanceof Date ? options.now : new Date();
  const allowedMediaHosts = options.allowedMediaHosts ?? null;

  if (!candidate || typeof candidate !== 'object') {
    return { valid: false, errors: ['Candidate must be a non-null object'] };
  }

  if (candidate.version !== SUPPORTED_CONTRACT_VERSION) {
    errors.push(`Unsupported contract version "${String(candidate.version)}"; expected "${SUPPORTED_CONTRACT_VERSION}"`);
  }

  try {
    const validateCandidateSchema = getCandidateValidator();
    const schemaOk = validateCandidateSchema(candidate);
    if (!schemaOk && validateCandidateSchema.errors) {
      for (const err of validateCandidateSchema.errors) {
        errors.push(`Schema error at ${err.instancePath || '/'}: ${err.message}`);
      }
    }
  } catch (err) {
    if (err instanceof EvalError) {
      // Fallback structural checks for restricted runtimes (e.g. Cloudflare workerd)
      if (!candidate.id || !/^[0-9a-f-]{36}$/i.test(String(candidate.id))) errors.push('id must be UUID');
      if (typeof candidate.revision !== 'number' || candidate.revision < 1) errors.push('revision must be >= 1');
      if (!candidate.slug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(candidate.slug))) errors.push('slug invalid');
      if (!candidate.title || !String(candidate.title).trim()) errors.push('title required');
      if (!candidate.markdown || !String(candidate.markdown).trim()) errors.push('markdown required');
      if (candidate.platform !== 'Daily Deploy') errors.push('platform must be Daily Deploy');
      if (candidate.status !== 'Available to Deploy') errors.push('status must be Available to Deploy');
      if (candidate.publicApproval !== true) errors.push('publicApproval must be true');
      if (candidate.synthetic !== false) errors.push('synthetic must be false');
      if (!candidate.developedAt) errors.push('developedAt required');
      if (!candidate.dueAt) errors.push('dueAt required');
    } else {
      throw err;
    }
  }

  // Mandatory cross-field check: approvedRevision === revision
  if (candidate.approvedRevision !== candidate.revision) {
    errors.push(
      `approvedRevision (${String(candidate.approvedRevision)}) must equal revision (${String(candidate.revision)})`,
    );
  }

  // Mandatory RFC3339 explicit-offset check & UTC instant dueAt <= now check
  if (typeof candidate.developedAt === 'string' && !RFC3339_WITH_OFFSET_RE.test(candidate.developedAt)) {
    errors.push('developedAt must be RFC3339 date-time with explicit offset');
  }

  if (typeof candidate.dueAt === 'string') {
    if (!RFC3339_WITH_OFFSET_RE.test(candidate.dueAt)) {
      errors.push('dueAt must be RFC3339 date-time with explicit offset');
    } else {
      const dueMs = Date.parse(candidate.dueAt);
      if (Number.isNaN(dueMs)) {
        errors.push('dueAt is not a parseable date-time');
      } else if (dueMs > now.getTime()) {
        errors.push(`dueAt (${candidate.dueAt}) is in the future relative to ${now.toISOString()}`);
      }
    }
  }

  // Media URL security & reviewed-host check
  if (Array.isArray(candidate.media)) {
    for (let i = 0; i < candidate.media.length; i++) {
      const item = candidate.media[i];
      if (item && typeof item.url === 'string') {
        const mediaCheck = validateMediaUrl(item.url, allowedMediaHosts);
        if (!mediaCheck.valid) {
          errors.push(`media[${i}].url: ${mediaCheck.reason}`);
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Projects a validated candidate to strictly the 8 allowlisted keys of public.schema.json
 * and validates the projected output.
 * @param {Record<string, any>} candidate
 * @returns {{ valid: boolean, record: Record<string, any> | null, errors: string[] }}
 */
export function projectToPublic(candidate) {
  if (!candidate || typeof candidate !== 'object') {
    return { valid: false, record: null, errors: ['Candidate must be an object'] };
  }

  const projected = {
    version: candidate.version,
    id: candidate.id,
    revision: candidate.revision,
    slug: candidate.slug,
    title: candidate.title,
    markdown: candidate.markdown,
    developedAt: candidate.developedAt,
    media: Array.isArray(candidate.media)
      ? candidate.media.map((m) => ({
          id: m.id,
          url: m.url,
          alt: m.alt,
        }))
      : [],
  };

  const validatePublicSchema = getPublicValidator();
  const valid = validatePublicSchema(projected);
  if (!valid) {
    const errors = (validatePublicSchema.errors || []).map(
      (err) => `Public schema error at ${err.instancePath || '/'}: ${err.message}`,
    );
    return { valid: false, record: null, errors };
  }

  return { valid: true, record: projected, errors: [] };
}

/**
 * Validates an existing public record against public.schema.json.
 * @param {unknown} record
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validatePublicRecord(record) {
  try {
    const validatePublicSchema = getPublicValidator();
    const valid = validatePublicSchema(record);
    if (!valid) {
      const errors = (validatePublicSchema.errors || []).map(
        (err) => `Public schema error at ${err.instancePath || '/'}: ${err.message}`,
      );
      return { valid: false, errors };
    }
    return { valid: true, errors: [] };
  } catch (err) {
    if (err instanceof EvalError) {
      // Fallback for restricted runtimes (e.g. Cloudflare workerd) where Ajv codegen is disallowed
      const r = record && typeof record === 'object' ? record : null;
      const ok =
        Boolean(r) &&
        r.version === SUPPORTED_CONTRACT_VERSION &&
        typeof r.id === 'string' &&
        typeof r.revision === 'number' &&
        typeof r.slug === 'string' &&
        typeof r.title === 'string' &&
        typeof r.markdown === 'string' &&
        typeof r.developedAt === 'string' &&
        Array.isArray(r.media);
      return ok ? { valid: true, errors: [] } : { valid: false, errors: ['Invalid public record structure'] };
    }
    throw err;
  }
}
