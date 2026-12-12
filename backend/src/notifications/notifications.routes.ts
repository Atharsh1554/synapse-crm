import { Router, type NextFunction, type Request, type Response } from 'express';
import { requireActiveOrg, requireAuth, type TokenVerifier } from '../auth/auth.middleware.js';
import type { TenantContext } from '../auth/tenant.guard.js';
import { parse } from '../common/validate.js';
import type { OrganizationRepository } from '../organizations/organization.types.js';
import type { NotificationRepository } from '../repositories/crm.repositories.js';
import {
  FcmService,
  fcmTokenSchema,
  notificationPreferencesSchema,
} from './fcm.service.js';

function ctxFrom(req: Request): TenantContext {
  const m = req.membership!;
  return { orgId: m.orgId, actorUid: m.uid, role: m.role };
}

const wrap =
  (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };

export function notificationsExtrasRouter(deps: {
  verifier: TokenVerifier;
  orgRepo: OrganizationRepository;
  notifications: NotificationRepository;
  fcmService: FcmService;
}): Router {
  const { verifier, orgRepo, notifications, fcmService } = deps;
  const r = Router();
  const auth = requireAuth(verifier);
  const member = [auth, requireActiveOrg(orgRepo, 'employee')];

  r.post(
    '/notifications/read-all',
    ...member,
    wrap(async (req, res) => {
      const ctx = ctxFrom(req);
      res.json({ data: await notifications.markAllRead(ctx.orgId, ctx.actorUid) });
    }),
  );

  r.get(
    '/notifications/preferences',
    ...member,
    wrap(async (req, res) => {
      res.json({ data: await fcmService.getPreferences(ctxFrom(req).actorUid) });
    }),
  );

  r.put(
    '/notifications/preferences',
    ...member,
    wrap(async (req, res) => {
      const prefs = parse(notificationPreferencesSchema, req.body);
      res.json({ data: await fcmService.updatePreferences(ctxFrom(req).actorUid, prefs) });
    }),
  );

  r.post(
    '/notifications/fcm-tokens',
    ...member,
    wrap(async (req, res) => {
      const ctx = ctxFrom(req);
      const body = parse(fcmTokenSchema, req.body);
      res.status(201).json({ data: await fcmService.registerDeviceToken(ctx.actorUid, ctx.orgId, body) });
    }),
  );

  r.delete(
    '/notifications/fcm-tokens',
    ...member,
    wrap(async (req, res) => {
      const body = parse(fcmTokenSchema.pick({ token: true }).strict(), req.body);
      await fcmService.removeDeviceToken(ctxFrom(req).actorUid, body.token);
      res.status(204).end();
    }),
  );

  return r;
}
