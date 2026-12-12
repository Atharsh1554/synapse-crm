import { describe, expect, it } from 'vitest';
import { decryptToken, encryptToken } from '../../src/integrations/token-crypto.js';

describe('Token encryption (AES-256-GCM)', () => {
  const key = 'test-encryption-key-at-least-32-chars!!';

  it('encrypts and decrypts refresh tokens with unique IVs', () => {
    const token = '1//0gFakeRefreshTokenForTesting';
    const c1 = encryptToken(token, key);
    const c2 = encryptToken(token, key);
    expect(c1).not.toBe(c2);
    expect(c1).not.toContain(token);
    expect(decryptToken(c1, key)).toBe(token);
    expect(decryptToken(c2, key)).toBe(token);
  });

  it('rejects tampered ciphertext or short encryption key', () => {
    const enc = encryptToken('secret-token', key);
    const tampered = `${enc.slice(0, -2)}AA`;
    expect(() => decryptToken(tampered, key)).toThrow();
    expect(() => encryptToken('secret-token', 'short')).toThrow();
  });
});
