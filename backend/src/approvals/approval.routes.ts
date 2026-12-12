import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireActiveOrg, requireAuth, type TokenVerifier } from '../auth/auth.middleware.js';
import type { TenantContext } from '../auth/tenant.guard.js';
import { param, parse } from '../common/validate.js';
import type { OrganizationRepository } from '../organizations/organization.types.js';
import { APPROVAL_STATUSES } from '../schemas/ai.schema.js';
import { docIdSchema, paginationQuerySchema } from '../schemas/common.schema.js';
import type { ApprovalExecutionService } from './approval.execution.service.js';

function ctxFrom(req: Request): TenantContext {
  const m = req.membership!;
  return { orgId: m.orgId, actorUid: m.uid, role: m.role };
}

const wrap =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };

const listQuerySchema = paginationQuerySchema.extend({
  status: z.enum(APPROVAL_STATUSES).optional(),
});

export function approvalRouter(deps: {
  verifier: TokenVerifier;
  orgRepo: OrganizationRepository;
  approvalService: ApprovalExecutionService;
}): Router {
  const { verifier, orgRepo, approvalService } = deps;
  const r = Router();
  const auth = requireAuth(verifier);
  const manager = [auth, requireActiveOrg(orgRepo, 'manager')];

  r.get(
    '/approvals',
    ...manager,
    wrap(async (req, res) => {
      const q = parse(listQuerySchema, req.query);
      res.json({ data: await approvalService.list(ctxFrom(req), q.status, q) });
    }),
  );

  r.get(
    '/approvals/:id',
    ...manager,
    wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await approvalService.getById(ctxFrom(req), id) });
    }),
  );

  r.post(
    '/approvals/:id/approve',
    ...manager,
    wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await approvalService.approveAndExecute(ctxFrom(req), id) });
    }),
  );

  r.post(
    '/approvals/:id/reject',
    ...manager,
    wrap(async (req, res) => {
      const id = parse(docIdSchema, param(req, 'id'));
      res.json({ data: await approvalService.reject(ctxFrom(req), id) });
    }),
  );

  return r;
}
