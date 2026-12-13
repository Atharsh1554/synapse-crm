import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  ProviderError,
  type AiProvider,
  type AiStructuredRequest,
} from '../../src/ai/providers/ai-provider.interface.js';
import { ModelRouter } from '../../src/ai/router/model-router.js';
import { ProviderRegistry } from '../../src/ai/router/provider-registry.js';
import { AiService } from '../../src/ai/services/ai.service.js';
import { AiUsageService } from '../../src/ai/usage/usage.service.js';
import { createApp } from '../../src/app.js';
import { adminAuth, adminDb } from '../../src/firebase/admin.js';
import { FirebaseTokenVerifier, FirebaseUserDirectory } from '../../src/firebase/firebase.auth.js';
import {
  FirestoreAgentLogRepository,
  FirestoreAiConversationRepository,
} from '../../src/firebase/firestore.ai.repository.js';
import { FirestoreOrganizationRepository } from '../../src/firebase/firestore.organization.repository.js';
import { FirestoreUsageRepository } from '../../src/firebase/firestore.usage.repository.js';
import { FirestoreAiIdempotencyRepository } from '../../src/firebase/firestore.ai-idempotency.repository.js';

const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;

async function signUp(email: string): Promise<string> {
  const res = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'password123', returnSecureToken: true }),
  });
  const body = (await res.json()) as { localId: string };
  await adminAuth().updateUser(body.localId, { emailVerified: true });
  const login = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'password123', returnSecureToken: true }),
  });
  return ((await login.json()) as { idToken: string }).idToken;
}

describe('AI APIs end-to-end (Auth + Firestore emulators, mocked AI provider)', () => {
  let app: ReturnType<typeof createApp>;
  let ownerTok: string;
  let empATok: string;
  let empBTok: string;
  let otherOrgTok: string;
  let orgA: string;
  let shouldFailProvider = false;
  let providerCalls = 0;
  let providerDelayMs = 0;
  let idempotencyRepo: FirestoreAiIdempotencyRepository;
  let orgRepo: FirestoreOrganizationRepository;
  let aiService: AiService;

  beforeAll(async () => {
    if (!AUTH || !process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside Auth + Firestore emulators');
    process.env.FIREBASE_PROJECT_ID = 'synapse-rules-test';

    const db = adminDb();
    orgRepo = new FirestoreOrganizationRepository(db);
    idempotencyRepo = new FirestoreAiIdempotencyRepository(db);

    const mockGemini: AiProvider = {
      name: 'gemini',
      capabilities: { structuredOutput: true, streaming: false },
      isConfigured: () => true,
      async generateText() {
        throw new Error('not used');
      },
      async generateStructured<T>(req: AiStructuredRequest<T>) {
        providerCalls++;
        if (providerDelayMs > 0) {
          await new Promise((r) => setTimeout(r, providerDelayMs));
        }
        if (shouldFailProvider) {
          throw new ProviderError('gemini', 'Simulated outage sk-secret1234567890', { retryable: false });
        }
        const plan = {
          intent: 'general_chat',
          targetAgent: 'manager.agent',
          requiresDataRetrieval: false,
          requiresApprovalForExecution: false,
          planSteps: ['Acknowledge request'],
          reply: 'SYNAPSE planned your request.',
        };
        return {
          provider: 'gemini',
          model: req.model,
          content: JSON.stringify(plan),
          parsed: req.schema.parse(plan),
          usage: { inputTokens: 120, outputTokens: 40, totalTokens: 160 },
          latencyMs: 15,
          finishReason: 'stop',
        };
      },
    };

    const registry = new ProviderRegistry();
    registry.register(mockGemini);

    aiService = new AiService({
      conversations: new FirestoreAiConversationRepository(db),
      agentLogs: new FirestoreAgentLogRepository(db),
      usage: new AiUsageService(new FirestoreUsageRepository(db)),
      router: new ModelRouter(registry, { maxRetries: 0 }),
      registry,
      idempotency: idempotencyRepo,
    });

    app = createApp({
      verifier: new FirebaseTokenVerifier(),
      repo: orgRepo,
      directory: new FirebaseUserDirectory(),
      aiService,
      corsOrigins: [],
      rateLimitPerMinute: 10_000,
    });

    const suffix = Date.now();
    ownerTok = await signUp(`ai_owner_${suffix}@test.com`);
    empATok = await signUp(`ai_empa_${suffix}@test.com`);
    empBTok = await signUp(`ai_empb_${suffix}@test.com`);
    otherOrgTok = await signUp(`ai_other_${suffix}@test.com`);

    orgA = (
      await request(app).post('/api/organizations').set('Authorization', `Bearer ${ownerTok}`).send({ name: 'AI Org' }).expect(201)
    ).body.organization.id;
    await request(app).post('/api/organizations').set('Authorization', `Bearer ${otherOrgTok}`).send({ name: 'Other Org' }).expect(201);

    await request(app).post(`/api/organizations/${orgA}/members`).set('Authorization', `Bearer ${ownerTok}`).send({ email: `ai_empa_${suffix}@test.com`, role: 'employee' }).expect(201);
    await request(app).post(`/api/organizations/${orgA}/members`).set('Authorization', `Bearer ${ownerTok}`).send({ email: `ai_empb_${suffix}@test.com`, role: 'employee' }).expect(201);
  });

  const hdr = (tok: string, orgId = orgA) => ({ Authorization: `Bearer ${tok}`, 'x-org-id': orgId });

  it('persists conversations, messages, and usage while enforcing tenant and owner isolation', async () => {
    const status = await request(app).get('/api/ai/status').set(hdr(empATok)).expect(200);
    expect(status.body.data.ready).toBe(true);

    const chat = await request(app).post('/api/ai/chat').set(hdr(empATok)).send({ prompt: 'Summarize today' }).expect(201);
    const convId = chat.body.data.conversationId as string;
    expect(chat.body.data.plan.reply).toBe('SYNAPSE planned your request.');
    expect(chat.body.data.metadata.usage.totalTokens).toBe(160);

    // Follow-up message in same conversation
    await request(app).post(`/api/ai/conversations/${convId}/messages`).set(hdr(empATok)).send({ prompt: 'Next step?' }).expect(201);

    // Owner of conversation can read; another employee in same org is forbidden; other org is forbidden; owner/admin can audit
    await request(app).get(`/api/ai/conversations/${convId}`).set(hdr(empATok)).expect(200);
    await request(app).get(`/api/ai/conversations/${convId}`).set(hdr(empBTok)).expect(403);
    await request(app).post(`/api/ai/conversations/${convId}/messages`).set(hdr(empBTok)).send({ prompt: 'Hijack' }).expect(403);
    await request(app).get(`/api/ai/conversations/${convId}`).set(hdr(otherOrgTok, orgA)).expect(403);
    await request(app).get(`/api/ai/conversations/${convId}`).set(hdr(ownerTok)).expect(200);

    // Usage recorded
    const usage = await request(app).get('/api/ai/usage').set(hdr(empATok)).expect(200);
    expect(usage.body.data.userTokens).toBe(320);
    expect(usage.body.data.orgTokens).toBe(320);
  });

  it('handles provider failures gracefully and redacts sensitive key patterns', async () => {
    shouldFailProvider = true;
    const res = await request(app).post('/api/ai/chat').set(hdr(empATok)).send({ prompt: 'Trigger failure' }).expect(503);
    expect(res.body.message).not.toContain('sk-secret1234567890');
    shouldFailProvider = false;
  });

  it('enforces persistent idempotency for duplicate, concurrent, and failed requests', async () => {
    const callsBefore = providerCalls;
    const usageBefore = (await request(app).get('/api/ai/usage').set(hdr(empATok)).expect(200)).body.data.orgTokens as number;

    const key = `idem-chat-${Date.now()}`;
    const first = await request(app)
      .post('/api/ai/chat')
      .set(hdr(empATok))
      .send({ prompt: 'Idempotent hello', idempotencyKey: key })
      .expect(201);

    // Duplicate retry returns exact original result without extra model call or usage
    const second = await request(app)
      .post('/api/ai/chat')
      .set(hdr(empATok))
      .send({ prompt: 'Idempotent hello', idempotencyKey: key })
      .expect(201);

    expect(second.body.data.conversationId).toBe(first.body.data.conversationId);
    expect(second.body.data.assistantMessage.id).toBe(first.body.data.assistantMessage.id);
    expect(providerCalls).toBe(callsBefore + 1);

    const usageAfter = (await request(app).get('/api/ai/usage').set(hdr(empATok)).expect(200)).body.data.orgTokens as number;
    expect(usageAfter).toBe(usageBefore + 160);

    // Different user using the same key string is isolated
    const otherUserRes = await request(app)
      .post('/api/ai/chat')
      .set(hdr(empBTok))
      .send({ prompt: 'Other user hello', idempotencyKey: key })
      .expect(201);
    expect(otherUserRes.body.data.conversationId).not.toBe(first.body.data.conversationId);

    // Concurrent duplicate request while IN_PROGRESS gets 409 Conflict
    const concKey = `idem-conc-${Date.now()}`;
    providerDelayMs = 250;
    const [r1, r2] = await Promise.all([
      request(app).post('/api/ai/chat').set(hdr(empATok)).send({ prompt: 'Concurrent', idempotencyKey: concKey }),
      new Promise<request.Response>((resolve) =>
        setTimeout(() => {
          void request(app).post('/api/ai/chat').set(hdr(empATok)).send({ prompt: 'Concurrent', idempotencyKey: concKey }).then(resolve);
        }, 40),
      ),
    ]);
    providerDelayMs = 0;
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);

    // Failed request can be retried safely with the same idempotencyKey
    const failKey = `idem-fail-${Date.now()}`;
    shouldFailProvider = true;
    await request(app).post('/api/ai/chat').set(hdr(empATok)).send({ prompt: 'Fail once', idempotencyKey: failKey }).expect(503);
    shouldFailProvider = false;
    await request(app).post('/api/ai/chat').set(hdr(empATok)).send({ prompt: 'Retry after fail', idempotencyKey: failKey }).expect(201);
  });

  it('enforces per-user+org AI rate limiting without trusting client headers', async () => {
    const limitedApp = createApp({
      verifier: new FirebaseTokenVerifier(),
      repo: orgRepo,
      directory: new FirebaseUserDirectory(),
      aiService,
      corsOrigins: [],
      rateLimitPerMinute: 2,
    });

    await request(limitedApp).post('/api/ai/chat').set(hdr(empATok)).send({ prompt: 'msg 1' }).expect(201);
    await request(limitedApp).post('/api/ai/chat').set(hdr(empATok)).send({ prompt: 'msg 2' }).expect(201);
    await request(limitedApp).post('/api/ai/chat').set(hdr(empATok)).set('x-forwarded-for', '1.2.3.4').send({ prompt: 'msg 3' }).expect(429);
  });

  it('paginates AI conversations in descending createdAt order', async () => {
    const page1 = await request(app).get('/api/ai/conversations?limit=1').set(hdr(empATok)).expect(200);
    expect(page1.body.data.items).toHaveLength(1);
    expect(page1.body.data.nextCursor).toBeTruthy();

    const page2 = await request(app)
      .get(`/api/ai/conversations?limit=1&cursor=${encodeURIComponent(page1.body.data.nextCursor)}`)
      .set(hdr(empATok))
      .expect(200);
    expect(page2.body.data.items).toHaveLength(1);
    expect(page2.body.data.items[0].id).not.toBe(page1.body.data.items[0].id);
    expect(new Date(page1.body.data.items[0].createdAt).getTime()).toBeGreaterThanOrEqual(
      new Date(page2.body.data.items[0].createdAt).getTime(),
    );
  });

  it('enforces Gemini-only free-tier mode, daily request quota, concurrent quota, and upstream 429 handling', async () => {
    const db = adminDb();
    let simulateUpstream429 = false;
    const freeRegistry = new ProviderRegistry();
    const geminiOnly: AiProvider = {
      name: 'gemini',
      capabilities: { structuredOutput: true, streaming: false },
      isConfigured: () => true,
      async generateText() {
        throw new Error('unused');
      },
      async generateStructured<T>(req: AiStructuredRequest<T>) {
        if (simulateUpstream429) {
          throw new ProviderError('gemini', 'RESOURCE_EXHAUSTED', { retryable: false, statusCode: 429 });
        }
        const plan = {
          intent: 'general_chat',
          targetAgent: 'manager.agent',
          requiresDataRetrieval: false,
          requiresApprovalForExecution: false,
          planSteps: ['Acknowledge request'],
          reply: 'Handled by Gemini only.',
        };
        return {
          provider: 'gemini' as const,
          model: req.model,
          content: JSON.stringify(plan),
          parsed: req.schema.parse(plan),
          usage: { inputTokens: 20, outputTokens: 10, totalTokens: 30 },
          latencyMs: 5,
          finishReason: 'stop',
        };
      },
      async *streamText() {},
    };
    freeRegistry.register(geminiOnly);
    // OpenAI intentionally not registered in FREE_TIER_MODE

    const quotaUsage = new AiUsageService(new FirestoreUsageRepository(db), {
      dailyOrgTokenLimit: 100_000,
      dailyUserTokenLimit: 25_000,
      dailyOrgCostLimitUsd: 1,
      dailyOrgRequestLimit: 2,
    });
    const freeService = new AiService({
      conversations: new FirestoreAiConversationRepository(db),
      agentLogs: new FirestoreAgentLogRepository(db),
      usage: quotaUsage,
      router: new ModelRouter(freeRegistry, { maxRetries: 0 }),
      registry: freeRegistry,
      idempotency: new FirestoreAiIdempotencyRepository(db),
    });

    const freeApp = createApp({
      verifier: new FirebaseTokenVerifier(),
      repo: orgRepo,
      directory: new FirebaseUserDirectory(),
      aiService: freeService,
      corsOrigins: [],
      rateLimitPerMinute: 1000,
    });

    // Separate org so daily usage starts at 0 requests
    const freeOrgId = (
      await request(freeApp)
        .post('/api/organizations')
        .set('Authorization', `Bearer ${ownerTok}`)
        .send({ name: 'Free Tier Quota Org' })
        .expect(201)
    ).body.organization.id as string;
    const freeHdr = { Authorization: `Bearer ${ownerTok}`, 'x-org-id': freeOrgId };

    // Confirm only Gemini is registered
    const statusRes = await request(freeApp).get('/api/ai/status').set(freeHdr).expect(200);
    expect(statusRes.body.data.configuredProviders).toEqual(['gemini']);
    expect(statusRes.body.data.configuredProviders).not.toContain('openai');

    // Request 1 succeeds via Gemini
    const ok1 = await request(freeApp).post('/api/ai/chat').set(freeHdr).send({ prompt: 'Hello 1' }).expect(201);
    expect(ok1.body.data.metadata.provider).toBe('gemini');

    // Upstream Gemini 429 handled gracefully as HTTP 429 ai_quota_exceeded
    simulateUpstream429 = true;
    const up429 = await request(freeApp).post('/api/ai/chat').set(freeHdr).send({ prompt: 'Hit 429' }).expect(429);
    expect(up429.body.error).toBe('ai_quota_exceeded');
    simulateUpstream429 = false;

    // Request 2 succeeds; then Request 3 & concurrent Request 4 hit dailyOrgRequestLimit=2
    await request(freeApp).post('/api/ai/chat').set(freeHdr).send({ prompt: 'Hello 2' }).expect(201);
    const [q3, q4] = await Promise.all([
      request(freeApp).post('/api/ai/chat').set(freeHdr).send({ prompt: 'Over quota 3' }),
      request(freeApp).post('/api/ai/chat').set(freeHdr).send({ prompt: 'Over quota 4' }),
    ]);
    expect(q3.status).toBe(429);
    expect(q4.status).toBe(429);
    expect(q3.body.error).toBe('ai_quota_exceeded');
  });
});
