import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireActiveOrg, requireAuth, type TokenVerifier } from '../auth/auth.middleware.js';
import type { TenantContext } from '../auth/tenant.guard.js';
import { param, parse } from '../common/validate.js';
import type { OrganizationRepository } from '../organizations/organization.types.js';
import type { EmailRepository, IntegrationRepository } from '../repositories/crm.repositories.js';
import { INTEGRATION_PROVIDERS } from '../schemas/ai.schema.js';
import { paginationQuerySchema } from '../schemas/common.schema.js';
import type { GoogleCalendarIntegrationService } from './calendar.service.js';
import type { GmailIntegrationService } from './gmail.service.js';
import type { GoogleOAuthService, GoogleProviderType } from './google-oauth.service.js';

function ctxFrom(req: Request): TenantContext {
  const m = req.membership!;
  return { orgId: m.orgId, actorUid: m.uid, role: m.role };
}

const wrap =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };

const providerParamSchema = z.enum(INTEGRATION_PROVIDERS);
const connectBodySchema = z.object({ redirectUri: z.string().url().optional() }).strict();
const callbackQuerySchema = z.object({
  code: z.string().min(1).max(2048),
  state: z.string().min(16).max(256),
});
const syncGmailBodySchema = z
  .object({
    q: z.string().trim().max(200).optional(),
    maxResults: z.number().int().min(1).max(50).optional(),
    pageToken: z.string().max(500).optional(),
  })
  .strict();

export function integrationsRouter(deps: {
  verifier: TokenVerifier;
  orgRepo: OrganizationRepository;
  integrationsRepo: IntegrationRepository;
  oauthService: GoogleOAuthService;
  gmailService: GmailIntegrationService;
  calendarService: GoogleCalendarIntegrationService;
  emailRepo: EmailRepository;
}): Router {
  const { verifier, orgRepo, integrationsRepo, oauthService, gmailService, calendarService, emailRepo } = deps;
  const r = Router();
  const auth = requireAuth(verifier);
  const employee = [auth, requireActiveOrg(orgRepo, 'employee')];
  const admin = [auth, requireActiveOrg(orgRepo, 'admin')];

  r.get(
    '/integrations',
    ...employee,
    wrap(async (req, res) => {
      const items = await integrationsRepo.listPublic(ctxFrom(req).orgId);
      res.json({
        data: {
          oauthConfigured: oauthService.isConfigured(),
          items,
        },
      });
    }),
  );

  r.post(
    '/integrations/google/:provider/connect',
    ...admin,
    wrap(async (req, res) => {
      const provider = parse(providerParamSchema, param(req, 'provider')) as GoogleProviderType;
      const body = parse(connectBodySchema, req.body ?? {});
      const result = await oauthService.startAuthorization(ctxFrom(req), provider, body.redirectUri);
      res.json({ data: result });
    }),
  );

  // Authenticated callback variant (SPA posts code & state) or standard GET callback
  r.get(
    '/integrations/google/callback',
    wrap(async (req, res) => {
      if (typeof req.query.error === 'string') {
        res.status(400).json({ error: 'oauth_denied', message: `Google authorization error: ${req.query.error}` });
        return;
      }
      const q = parse(callbackQuerySchema, req.query);
      const saved = await oauthService.handleCallback({ code: q.code, state: q.state });
      res.json({ data: saved });
    }),
  );

  r.post(
    '/integrations/google/callback',
    ...admin,
    wrap(async (req, res) => {
      const body = parse(callbackQuerySchema, req.body);
      const ctx = ctxFrom(req);
      const saved = await oauthService.handleCallback({
        code: body.code,
        state: body.state,
        callerUid: ctx.actorUid,
        callerOrgId: ctx.orgId,
      });
      res.json({ data: saved });
    }),
  );

  r.post(
    '/integrations/google/:provider/disconnect',
    ...admin,
    wrap(async (req, res) => {
      const provider = parse(providerParamSchema, param(req, 'provider')) as GoogleProviderType;
      await oauthService.disconnect(ctxFrom(req), provider);
      res.status(204).end();
    }),
  );

  r.post(
    '/integrations/gmail/sync',
    ...employee,
    wrap(async (req, res) => {
      const body = parse(syncGmailBodySchema, req.body ?? {});
      res.json({ data: await gmailService.syncInbox(ctxFrom(req), body) });
    }),
  );

  r.post(
    '/integrations/calendar/sync',
    ...employee,
    wrap(async (req, res) => {
      res.json({ data: await calendarService.syncEvents(ctxFrom(req)) });
    }),
  );

  // Synchronized & drafted CRM emails (org-scoped)
  r.get(
    '/emails',
    ...employee,
    wrap(async (req, res) => {
      const q = parse(paginationQuerySchema, req.query);
      res.json({ data: await emailRepo.list(ctxFrom(req).orgId, q) });
    }),
  );

  return r;
}
