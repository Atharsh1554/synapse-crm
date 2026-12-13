import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import type { TokenVerifier, VerifiedUser } from '../../src/auth/auth.middleware.js';
import { validateProductionSecrets } from '../../src/config/secrets.js';
import { buildRedisStore, initRateLimitStore } from '../../src/middleware/rate-limit.js';
import type { OrganizationRepository, UserDirectory } from '../../src/organizations/organization.types.js';

const mockVerifier: TokenVerifier = {
  async verify(token: string): Promise<VerifiedUser> {
    if (token === 'valid-id-token') {
      return { uid: 'u1', email: 'u1@example.com', emailVerified: true, displayName: 'User One' };
    }
    throw new Error('Invalid ID token');
  },
};

const mockOrgRepo = {
  async listMembershipsForUser() {
    return [];
  },
} as unknown as OrganizationRepository;

const mockDirectory = {} as UserDirectory;

function createMockRedisSendCommand() {
  const counters = new Map<string, { count: number; expiresAt: number }>();

  return async (...args: string[]): Promise<number | string | (number | string)[]> => {
    const cmd = (args[0] ?? '').toUpperCase();
    if (cmd === 'SCRIPT' && (args[1] ?? '').toUpperCase() === 'LOAD') {
      return 'sha-mock-increment';
    }
    if (cmd === 'EVALSHA') {
      const key = args[2] ?? '';
      const windowMs = Number(args[4] ?? 60_000);
      const now = Date.now();
      const existing = counters.get(key);
      if (!existing || existing.expiresAt <= now) {
        counters.set(key, { count: 1, expiresAt: now + windowMs });
        return [1, windowMs];
      }
      existing.count += 1;
      return [existing.count, Math.max(1, existing.expiresAt - now)];
    }
    if (cmd === 'DECR') {
      const key = args[1] ?? '';
      const existing = counters.get(key);
      if (existing) existing.count = Math.max(0, existing.count - 1);
      return existing?.count ?? 0;
    }
    if (cmd === 'DEL') {
      counters.delete(args[1] ?? '');
      return 1;
    }
    return 'OK';
  };
}

describe('Phase 14 Staging Security Blockers', () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it('enforces Firebase App Check on /api routes while keeping /health and /ready accessible', async () => {
    const app = createApp({
      verifier: mockVerifier,
      repo: mockOrgRepo,
      directory: mockDirectory,
      corsOrigins: ['https://synapse-crm-staging.web.app'],
      appCheck: {
        enforced: true,
        verifier: {
          async verifyToken(token: string) {
            if (token === 'valid-appcheck') return { appId: 'app-staging' };
            throw new Error('Bad AppCheck token');
          },
        },
      },
    });

    await request(app).get('/health').expect(200);
    await request(app).get('/ready').expect(200);

    // Missing or invalid App Check token is rejected with 401
    await request(app).get('/api/me').set('Authorization', 'Bearer valid-id-token').expect(401);
    await request(app)
      .get('/api/me')
      .set('Authorization', 'Bearer valid-id-token')
      .set('X-Firebase-AppCheck', 'bad-token')
      .expect(401);

    // Valid App Check token + ID token succeeds
    const ok = await request(app)
      .get('/api/me')
      .set('Authorization', 'Bearer valid-id-token')
      .set('X-Firebase-AppCheck', 'valid-appcheck')
      .expect(200);
    expect(ok.body.user.uid).toBe('u1');

    // Valid App Check token + invalid Firebase ID token is still rejected with 401
    await request(app)
      .get('/api/me')
      .set('Authorization', 'Bearer invalid-id-token')
      .set('X-Firebase-AppCheck', 'valid-appcheck')
      .expect(401);
  });

  it('returns 503 on /ready when Firestore or Redis readiness check fails', async () => {
    const app = createApp({
      verifier: mockVerifier,
      repo: mockOrgRepo,
      directory: mockDirectory,
      corsOrigins: [],
      readinessCheck: async () => {
        throw new Error('Could not load the default credentials');
      },
    });

    await request(app).get('/health').expect(200);
    const ready = await request(app).get('/ready').expect(503);
    expect(ready.body.status).toBe('not_ready');
  });

  it('shares rate-limit counters across multiple app instances via RedisStore', async () => {
    const sendCommand = createMockRedisSendCommand();
    const factory = (prefix: string) => buildRedisStore(sendCommand, prefix);

    const instanceA = createApp({
      verifier: mockVerifier,
      repo: mockOrgRepo,
      directory: mockDirectory,
      corsOrigins: [],
      rateLimitPerMinute: 2,
      rateLimitStoreFactory: factory,
    });
    const instanceB = createApp({
      verifier: mockVerifier,
      repo: mockOrgRepo,
      directory: mockDirectory,
      corsOrigins: [],
      rateLimitPerMinute: 2,
      rateLimitStoreFactory: factory,
    });

    await request(instanceA).get('/health').expect(200);
    await request(instanceB).get('/health').expect(200);
    // 3rd request hits instanceA and is rate-limited across the shared store
    await request(instanceA).get('/health').expect(429);
  });

  it('fails fast when REQUIRE_REDIS_RATE_LIMIT=true without REDIS_URL', async () => {
    process.env.REQUIRE_REDIS_RATE_LIMIT = 'true';
    delete process.env.REDIS_URL;
    await expect(initRateLimitStore()).rejects.toThrow(/REDIS_URL is required/i);
  });

  it('enforces CORS allowlist headers strictly', async () => {
    const app = createApp({
      verifier: mockVerifier,
      repo: mockOrgRepo,
      directory: mockDirectory,
      corsOrigins: ['https://synapse-crm-staging.web.app'],
    });

    const allowed = await request(app).get('/health').set('Origin', 'https://synapse-crm-staging.web.app').expect(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('https://synapse-crm-staging.web.app');

    const blocked = await request(app).get('/health').set('Origin', 'https://evil.example.com').expect(200);
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('validates production secrets and flags missing Redis/AppCheck/encryption keys', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.INTEGRATION_ENCRYPTION_KEY;
    delete process.env.REDIS_URL;
    delete process.env.APP_CHECK_ENFORCED;

    const report = validateProductionSecrets();
    expect(report.hasRedisUrl).toBe(false);
    expect(report.appCheckEnforced).toBe(false);
    expect(report.warnings.some((w) => w.includes('REDIS_URL'))).toBe(true);
    expect(report.warnings.some((w) => w.includes('APP_CHECK_ENFORCED'))).toBe(true);
    expect(report.warnings.some((w) => w.includes('INTEGRATION_ENCRYPTION_KEY'))).toBe(true);
  });
});
