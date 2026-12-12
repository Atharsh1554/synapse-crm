import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const ALGO = 'aes-256-gcm';

function deriveKey(rawKey: string): Buffer {
  if (!rawKey || rawKey.trim().length < 16) {
    throw new Error('INTEGRATION_ENCRYPTION_KEY (min 16 chars) is required for token encryption');
  }
  return createHash('sha256').update(rawKey).digest();
}

export function encryptToken(plaintext: string, rawKey = process.env.INTEGRATION_ENCRYPTION_KEY ?? ''): string {
  const key = deriveKey(rawKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptToken(payload: string, rawKey = process.env.INTEGRATION_ENCRYPTION_KEY ?? ''): string {
  const key = deriveKey(rawKey);
  const parts = payload.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted token format');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const decipher = createDecipheriv(ALGO, key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
