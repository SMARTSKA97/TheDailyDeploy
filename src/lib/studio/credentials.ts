import crypto from 'node:crypto';

/**
 * Server-side AES-256-GCM envelope encryption for connected platform account credentials.
 * Never logs or returns plaintext secrets to client bundles or API responses.
 */
export interface EncryptedBlob {
  ciphertext: string; // base64(iv + authTag + encrypted)
  keyVersion: string;
}

function deriveKey(masterSecret: string): Buffer {
  if (!masterSecret || masterSecret.trim().length < 16) {
    throw new Error('STUDIO_CREDENTIAL_KEY must be at least 16 characters');
  }
  return crypto.createHash('sha256').update(masterSecret, 'utf8').digest();
}

export function encryptCredentials(
  payload: Record<string, unknown>,
  masterSecret: string,
  keyVersion = 'v1'
): EncryptedBlob {
  const key = deriveKey(masterSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plain = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: Buffer.concat([iv, tag, encrypted]).toString('base64'),
    keyVersion,
  };
}

export function decryptCredentials<T = Record<string, unknown>>(
  ciphertextB64: string,
  masterSecret: string
): T {
  const key = deriveKey(masterSecret);
  const raw = Buffer.from(ciphertextB64, 'base64');
  if (raw.byteLength < 29) {
    throw new Error('Encrypted credential payload is malformed');
  }
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const data = raw.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(plain.toString('utf8')) as T;
}

export function maskSecret(value: string | null | undefined): string {
  if (!value) return '(not set)';
  if (value.length <= 6) return '******';
  return `${value.slice(0, 3)}…${value.slice(-3)}`;
}
