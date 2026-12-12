import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireActiveOrg, requireAuth, type TokenVerifier } from '../auth/auth.middleware.js';
import type { TenantContext } from '../auth/tenant.guard.js';
import { param, parse } from '../common/validate.js';
import type { OrganizationRepository } from '../organizations/organization.types.js';
import {
  AGENT_RUN_STATUSES,
  createAutomationRuleSchema,
  updateAutomationRuleSchema,
} from '../schemas/ai.schema.js';
import { docIdSchema, paginationQuerySchema } from '../schemas/common.schema.js';
import type { AutomationService } from './automation.service.js';

function ctxFrom(req: Request): TenantContext {
  const m = req.membership!;
  return { orgId: m.orgId, actorUid: m.uid, role: m.role };
}

function versionHeader(req: Request): number | undefined {
  const raw = req.header('if-match-version');
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

const wrap =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };

const runsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(AGENT_RUN_STATUSES).optional(),
});

export function automationRouter(deps: {
  verifier: TokenVerifier;
  orgRepo: OrganizationRepository;
  automationService: AutomationService;
}): Router {
  const { verifier, orgRepo, automationService } = deps;
  const r = Router();
  const auth = requireAuth(verifier);
  const manager = [auth, requireActiveOrg(orgRepo, 'manager')];
  const admin = [auth, requireActiveOrg(orgRepo, 'admin')];

  // Agent Run Monitoring & Status (manager+)
  r.get(
    '/automation/runs',
    ...manager,
    wrap(async (req, res) => {
      const q = parse(runsQuerySchema, req.query);
      res.json({ data: await automationService.listRuns(ctxFrom(req), q) });
    }),
  );

  r.get(
    '/automation/runs/:id',
    ...manager,
    wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await automationService.getRunWithActions(ctxFrom(req), id) });
    }),
  );

  r.get(
    '/automation/status',
    ...manager,
    wrap(async (req, res) => {
      res.json({ data: await automationService.getAgentStatusSummary(ctxFrom(req)) });
    }),
  );

  // Automation Rules (read: manager+, write: admin+)
  r.get(
    '/automation/rules',
    ...manager,
    wrap(async (req, res) => {
      const q = parse(paginationQuerySchema, req.query);
      res.json({ data: await automationService.listRules(ctxFrom(req), q) });
    }),
  );

  r.get(
    '/automation/rules/:id',
    ...manager,
    wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await automationService.getRule(ctxFrom(req), id) });
    }),
  );

  r.post(
    '/automation/rules',
    ...admin,
    wrap(async (req, res) => {
      const input = parse(createAutomationRuleSchema, req.body);
      res.status(201).json({ data: await automationService.createRule(ctxFrom(req), input) });
    }),
  );

  r.patch(
    '/automation/rules/:id',
    ...admin,
    wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      const patch = parse(updateAutomationRuleSchema, req.body);
      res.json({ data: await automationService.updateRule(ctxFrom(req), id, patch, versionHeader(req)) });
    }),
  );

  r.delete(
    '/automation/rules/:id',
    ...admin,
    wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      await automationService.deleteRule(ctxFrom(req), id);
      res.status(204).end();
    }),
  );

  return r;
}
