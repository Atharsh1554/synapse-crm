import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireActiveOrg, requireAuth, type TokenVerifier } from '../auth/auth.middleware.js';
import type { TenantContext } from '../auth/tenant.guard.js';
import { parse } from '../common/validate.js';
import type { OrganizationRepository } from '../organizations/organization.types.js';
import { isoDateTimeSchema, paginationQuerySchema } from '../schemas/common.schema.js';
import type { AnalyticsService } from './analytics.service.js';
import type { DailyBriefingService } from './briefing.service.js';

function ctxFrom(req: Request): TenantContext {
  const m = req.membership!;
  return { orgId: m.orgId, actorUid: m.uid, role: m.role };
}

const wrap =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };

const rangeQuerySchema = z.object({
  startDate: isoDateTimeSchema.optional(),
  endDate: isoDateTimeSchema.optional(),
});

export function analyticsRouter(deps: {
  verifier: TokenVerifier;
  orgRepo: OrganizationRepository;
  analyticsService: AnalyticsService;
  briefingService: DailyBriefingService;
}): Router {
  const { verifier, orgRepo, analyticsService, briefingService } = deps;
  const r = Router();
  const auth = requireAuth(verifier);
  const employee = [auth, requireActiveOrg(orgRepo, 'employee')];
  const manager = [auth, requireActiveOrg(orgRepo, 'manager')];

  r.get(
    '/analytics/summary',
    ...employee,
    wrap(async (req, res) => {
      const q = parse(rangeQuerySchema, req.query);
      res.json({ data: await analyticsService.getSummary(ctxFrom(req), q) });
    }),
  );

  r.get(
    '/analytics/briefings',
    ...employee,
    wrap(async (req, res) => {
      const q = parse(paginationQuerySchema, req.query);
      res.json({ data: await briefingService.list(ctxFrom(req), q) });
    }),
  );

  r.post(
    '/analytics/briefings/today',
    ...manager,
    wrap(async (req, res) => {
      const ctx = ctxFrom(req);
      res.json({ data: await briefingService.getOrGenerateForDate(ctx.orgId, ctx.actorUid) });
    }),
  );

  return r;
}
