import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireOrgMember, type TokenVerifier } from '../auth/auth.middleware.js';
import { param, parse } from '../common/validate.js';
import type { OrganizationService } from './organization.service.js';
import type { OrganizationRepository } from './organization.types.js';
import { ROLES } from './roles.js';

const orgIdParam = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
const uidParam = z.string().min(1).max(128);
const createOrgBody = z.object({ name: z.string().trim().min(2).max(100) }).strict();
const updateOrgBody = createOrgBody;
const addMemberBody = z
  .object({ email: z.string().trim().toLowerCase().email().max(254), role: z.enum(ROLES) })
  .strict();
const roleBody = z.object({ role: z.enum(ROLES) }).strict();

export function organizationRouter(deps: {
  verifier: TokenVerifier;
  repo: OrganizationRepository;
  service: OrganizationService;
}): Router {
  const { verifier, repo, service } = deps;
  const r = Router();
  const auth = requireAuth(verifier);

  r.get('/me', auth, async (req, res, next) => {
    try {
      const organizations = await service.listMyOrganizations(req.user!.uid);
      res.json({ user: req.user, organizations });
    } catch (e) {
      next(e);
    }
  });

  r.post('/organizations', auth, async (req, res, next) => {
    try {
      const { name } = parse(createOrgBody, req.body);
      res.status(201).json(await service.createOrganization(req.user!, name));
    } catch (e) {
      next(e);
    }
  });

  // Every /organizations/:orgId/* route: authenticated + validated id + membership loaded from DB.
  const scoped = Router({ mergeParams: true });
  r.use('/organizations/:orgId', auth, (req, _res, next) => {
    try {
      parse(orgIdParam, param(req, 'orgId'));
      next();
    } catch (e) {
      next(e);
    }
  }, scoped);

  scoped.get('/', requireOrgMember(repo, 'employee'), async (req, res, next) => {
    try {
      res.json({ organization: await service.getOrganization(param(req, 'orgId')), role: req.membership!.role });
    } catch (e) {
      next(e);
    }
  });

  scoped.patch('/', requireOrgMember(repo, 'admin'), async (req, res, next) => {
    try {
      const { name } = parse(updateOrgBody, req.body);
      res.json(await service.updateOrganization(param(req, 'orgId'), req.membership!, name));
    } catch (e) {
      next(e);
    }
  });

  scoped.get('/members', requireOrgMember(repo, 'employee'), async (req, res, next) => {
    try {
      res.json(await service.listMembers(param(req, 'orgId')));
    } catch (e) {
      next(e);
    }
  });

  scoped.post('/members', requireOrgMember(repo, 'admin'), async (req, res, next) => {
    try {
      const { email, role } = parse(addMemberBody, req.body);
      res.status(201).json(await service.addMember(param(req, 'orgId'), req.membership!, email, role));
    } catch (e) {
      next(e);
    }
  });

  scoped.patch('/members/:uid', requireOrgMember(repo, 'admin'), async (req, res, next) => {
    try {
      const uid = parse(uidParam, param(req, 'uid'));
      const { role } = parse(roleBody, req.body);
      res.json(await service.changeRole(param(req, 'orgId'), req.membership!, uid, role));
    } catch (e) {
      next(e);
    }
  });

  scoped.delete('/members/:uid', requireOrgMember(repo, 'employee'), async (req, res, next) => {
    try {
      const uid = parse(uidParam, param(req, 'uid'));
      await service.removeMember(param(req, 'orgId'), req.membership!, uid);
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  return r;
}
