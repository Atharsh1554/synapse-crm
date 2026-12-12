import { Router, type NextFunction, type Request, type Response } from 'express';
import { ipKeyGenerator, rateLimit, type Store } from 'express-rate-limit';
import { requireActiveOrg, requireAuth, type TokenVerifier } from '../auth/auth.middleware.js';
import type { TenantContext } from '../auth/tenant.guard.js';
import { param, parse } from '../common/validate.js';
import type { OrganizationRepository } from '../organizations/organization.types.js';
import { docIdSchema, paginationQuerySchema } from '../schemas/common.schema.js';
import { aiChatRequestSchema, aiMessageRequestSchema } from './schemas/ai-io.schema.js';
import type { AiService } from './services/ai.service.js';

function ctxFrom(req: Request): TenantContext {
  const m = req.membership!;
  return { orgId: m.orgId, actorUid: m.uid, role: m.role };
}

const wrap =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };

export function aiRouter(deps: {
  verifier: TokenVerifier;
  orgRepo: OrganizationRepository;
  aiService: AiService;
  rateLimitPerMinute?: number;
  rateLimitStoreFactory?: (prefix: string) => Store | undefined;
}): Router {
  const { verifier, orgRepo, aiService } = deps;
  const r = Router();
  const auth = requireAuth(verifier);
  const member = [auth, requireActiveOrg(orgRepo, 'employee')];

  const buildRateLimitKey = (req: Request): string => {
    // Only use verified token/membership identity; never trust client-supplied identity headers.
    if (req.membership?.orgId && req.user?.uid) {
      return `${req.membership.orgId}:${req.user.uid}`;
    }
    return ipKeyGenerator(req.ip ?? '0.0.0.0');
  };

  // Dedicated AI rate limiters (write/chat stricter than reads)
  const aiLimiter = rateLimit({
    windowMs: 60_000,
    limit: deps.rateLimitPerMinute ?? 30,
    keyGenerator: buildRateLimitKey,
    store: deps.rateLimitStoreFactory?.('rl:ai-write:'),
    standardHeaders: true,
    legacyHeaders: false,
  });

  const aiReadLimiter = rateLimit({
    windowMs: 60_000,
    limit: (deps.rateLimitPerMinute ?? 30) * 4,
    keyGenerator: buildRateLimitKey,
    store: deps.rateLimitStoreFactory?.('rl:ai-read:'),
    standardHeaders: true,
    legacyHeaders: false,
  });

  r.get('/ai/status', ...member, aiReadLimiter, (_req, res) => {
    res.json({ data: aiService.getStatus() });
  });

  r.post(
    '/ai/chat',
    ...member,
    aiLimiter,
    wrap(async (req, res) => {
      const body = parse(aiChatRequestSchema, req.body);
      res.status(201).json({ data: await aiService.chat(ctxFrom(req), body) });
    }),
  );

  r.get(
    '/ai/conversations',
    ...member,
    aiReadLimiter,
    wrap(async (req, res) => {
      const q = parse(paginationQuerySchema, req.query);
      res.json({ data: await aiService.listConversations(ctxFrom(req), q) });
    }),
  );

  r.get(
    '/ai/conversations/:id',
    ...member,
    aiReadLimiter,
    wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      const q = parse(paginationQuerySchema, req.query);
      res.json({ data: await aiService.getConversationWithMessages(ctxFrom(req), id, q) });
    }),
  );

  r.post(
    '/ai/conversations/:id/messages',
    ...member,
    aiLimiter,
    wrap(async (req, res) => {
      const conversationId = parse(docIdSchema, param(req, 'id'));
      const body = parse(aiMessageRequestSchema, req.body);
      res.status(201).json({
        data: await aiService.chat(ctxFrom(req), { ...body, conversationId }),
      });
    }),
  );

  r.get(
    '/ai/usage',
    ...member,
    aiReadLimiter,
    wrap(async (req, res) => {
      res.json({ data: await aiService.getUsageSummary(ctxFrom(req)) });
    }),
  );

  return r;
}
