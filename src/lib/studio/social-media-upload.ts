import crypto from 'node:crypto';
import type { DestinationId } from './adapters.ts';

export interface SocialMediaAsset {
  id: string;
  data: Uint8Array;
  mimeType: string;
  alt: string;
  sha256?: string;
}

const MAX_BYTES_BY_PLATFORM: Partial<Record<DestinationId, number>> = {
  linkedin: 5 * 1024 * 1024,
  facebook: 10 * 1024 * 1024,
  x: 5 * 1024 * 1024,
  devto: 5 * 1024 * 1024,
};

const MAX_IMAGES_BY_PLATFORM: Partial<Record<DestinationId, number>> = {
  linkedin: 9,
  facebook: 10,
  x: 4,
  devto: 1,
};

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

/**
 * Validates ordered social media attachments before any external upload or post.
 * Fails closed so required media can never be silently dropped to publish text-only.
 */
export function validateSocialMediaAttachments(
  destination: DestinationId,
  assets: SocialMediaAsset[]
): { ok: true } | { ok: false; error: string } {
  const maxCount = MAX_IMAGES_BY_PLATFORM[destination];
  if (maxCount !== undefined && assets.length > maxCount) {
    return {
      ok: false,
      error: `${destination} supports at most ${maxCount} image(s); got ${assets.length}.`,
    };
  }

  const maxBytes = MAX_BYTES_BY_PLATFORM[destination] ?? 5 * 1024 * 1024;
  for (let i = 0; i < assets.length; i++) {
    const a = assets[i];
    if (!a.id) return { ok: false, error: `Media item #${i + 1} is missing an id.` };
    if (!ALLOWED_TYPES.has(a.mimeType)) {
      return { ok: false, error: `Unsupported media type "${a.mimeType}" for ${destination} (item ${a.id}).` };
    }
    if (!a.data || a.data.byteLength === 0 || a.data.byteLength > maxBytes) {
      return {
        ok: false,
        error: `Media item ${a.id} size (${a.data?.byteLength ?? 0} bytes) exceeds ${destination} limit (${maxBytes} bytes).`,
      };
    }
    if (!a.alt || !a.alt.trim()) {
      return { ok: false, error: `Media item ${a.id} is missing required alt text.` };
    }
    if (a.sha256) {
      const actual = crypto.createHash('sha256').update(a.data).digest('hex');
      if (actual !== a.sha256.toLowerCase()) {
        return { ok: false, error: `SHA-256 integrity mismatch for media item ${a.id}.` };
      }
    }
  }
  return { ok: true };
}

/**
 * Uploads an image via LinkedIn REST Images API (initializeUpload -> PUT bytes).
 */
export async function uploadLinkedInImage(
  asset: SocialMediaAsset,
  config: {
    accessToken: string;
    authorUrn: string;
    apiVersion?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<{ ok: true; imageUrn: string; altText: string } | { ok: false; error: string }> {
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;
  const apiVersion = config.apiVersion || '202506';

  const initRes = await fetchImpl('https://api.linkedin.com/rest/images?action=initializeUpload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      'LinkedIn-Version': apiVersion,
      'X-Restli-Protocol-Version': '2.0.0',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      initializeUploadRequest: { owner: config.authorUrn },
    }),
  });
  if (!initRes.ok) {
    return { ok: false, error: `LinkedIn image init failed (${initRes.status}) for ${asset.id}` };
  }

  const initData = (await initRes.json()) as {
    value?: { uploadUrl?: string; image?: string };
  };
  const uploadUrl = initData.value?.uploadUrl;
  const imageUrn = initData.value?.image;
  if (!uploadUrl || !imageUrn) {
    return { ok: false, error: `LinkedIn image init returned incomplete uploadUrl/imageUrn for ${asset.id}` };
  }

  const putRes = await fetchImpl(uploadUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      'Content-Type': asset.mimeType,
    },
    body: asset.data as BodyInit,
  });
  if (!putRes.ok) {
    return { ok: false, error: `LinkedIn image upload PUT failed (${putRes.status}) for ${asset.id}` };
  }

  return { ok: true, imageUrn, altText: asset.alt.trim() };
}

/**
 * Uploads an unpublished Facebook Page photo and returns its media_fbid for multi-image posts.
 */
export async function uploadFacebookPhotoUnpublished(
  asset: SocialMediaAsset,
  config: {
    pageId: string;
    pageAccessToken: string;
    apiVersion?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<{ ok: true; mediaFbid: string } | { ok: false; error: string }> {
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;
  const apiVersion = config.apiVersion || 'v21.0';

  const form = new FormData();
  form.append('published', 'false');
  form.append('access_token', config.pageAccessToken);
  form.append('caption', asset.alt.trim());
  form.append('source', new Blob([asset.data as BlobPart], { type: asset.mimeType }), asset.id);

  const res = await fetchImpl(
    `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(config.pageId)}/photos`,
    { method: 'POST', body: form }
  );
  if (!res.ok) {
    return { ok: false, error: `Facebook photo upload failed (${res.status}) for ${asset.id}` };
  }
  const data = (await res.json()) as { id?: string };
  if (!data.id) {
    return { ok: false, error: `Facebook photo upload returned no id for ${asset.id}` };
  }
  return { ok: true, mediaFbid: data.id };
}
