import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { rateLimit, type Store } from 'express-rate-limit';
import { requireAppCheck, type AppCheckVerifier } from './middleware/appcheck.middleware.js';
import { requestLogger } from './middleware/logger.middleware.js';
import { errorHandler } from './common/error.middleware.js';
import type { TokenVerifier } from './auth/auth.middleware.js';
import type { OrganizationRepository, UserDirectory } from './organizations/organization.types.js';
import { OrganizationService } from './organizations/organization.service.js';
import { organizationRouter } from './organizations/organization.routes.js';
import { crmRouter } from './crm/crm.routes.js';
import type { CrmRepositories } from './crm/crm.service.js';
import { aiRouter } from './ai/ai.routes.js';
import type { AiService } from './ai/services/ai.service.js';
import { approvalRouter } from './approvals/approval.routes.js';
import type { ApprovalExecutionService } from './approvals/approval.execution.service.js';
import { automationRouter } from './automation/automation.routes.js';
import type { AutomationService } from './automation/automation.service.js';
import { integrationsRouter } from './integrations/integrations.routes.js';
import type { GoogleCalendarIntegrationService } from './integrations/calendar.service.js';
import type { GmailIntegrationService } from './integrations/gmail.service.js';
import type { GoogleOAuthService } from './integrations/google-oauth.service.js';
import type { EmailRepository, IntegrationRepository, NotificationRepository } from './repositories/crm.repositories.js';
import { analyticsRouter } from './analytics/analytics.routes.js';
import type { AnalyticsService } from './analytics/analytics.service.js';
import type { DailyBriefingService } from './analytics/briefing.service.js';
import { notificationsExtrasRouter } from './notifications/notifications.routes.js';
import type { FcmService } from './notifications/fcm.service.js';

export interface AppDeps {
  verifier: TokenVerifier;
  repo: OrganizationRepository;
  directory: UserDirectory;
  crmRepos?: CrmRepositories;
  aiService?: AiService;
  approvalService?: ApprovalExecutionService;
  automationService?: AutomationService;
  integrationsDeps?: {
    integrationsRepo: IntegrationRepository;
    oauthService: GoogleOAuthService;
    gmailService: GmailIntegrationService;
    calendarService: GoogleCalendarIntegrationService;
    emailRepo: EmailRepository;
  };
  analyticsDeps?: {
    analyticsService: AnalyticsService;
    briefingService: DailyBriefingService;
  };
  notificationsExtrasDeps?: {
    notifications: NotificationRepository;
    fcmService: FcmService;
  };
  corsOrigins: string[];
  rateLimitPerMinute?: number;
  rateLimitStoreFactory?: (prefix: string) => Store | undefined;
  appCheck?: { verifier?: AppCheckVerifier; enforced: boolean };
  readinessCheck?: () => Promise<boolean>;
}

/**
 * Builds the HTTP app from injected dependencies. server.ts wires the real Firebase
 * implementations; there is no authentication bypass anywhere in this module.
 *
 * NOTE: the legacy PostgreSQL routers (src/modules/*) are intentionally NOT mounted:
 * they are unauthenticated and not tenant-scoped. They remain in the repo until the
 * Firestore migration is verified.
 */
export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: deps.corsOrigins, credentials: false }));
  app.use(express.json({ limit: '100kb' }));
  app.use(requestLogger);
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: deps.rateLimitPerMinute ?? 300,
      store: deps.rateLimitStoreFactory?.('rl:global:'),
      standardHeaders: true,
      legacyHeaders: false,
    }),
  );

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'synapse-backend' });
  });

  app.get('/ready', async (_req, res) => {
    if (!deps.readinessCheck) {
      res.json({ status: 'ready', service: 'synapse-backend' });
      return;
    }
    try {
      const ok = await deps.readinessCheck();
      if (ok) {
        res.json({ status: 'ready', service: 'synapse-backend' });
      } else {
        res.status(503).json({ status: 'not_ready', service: 'synapse-backend' });
      }
    } catch {
      res.status(503).json({ status: 'not_ready', service: 'synapse-backend' });
    }
  });

  app.use(
    '/api',
    requireAppCheck(deps.appCheck?.verifier, { enforced: Boolean(deps.appCheck?.enforced) }),
  );

  const service = new OrganizationService(deps.repo, deps.directory);
  app.use('/api', organizationRouter({ verifier: deps.verifier, repo: deps.repo, service }));
  if (deps.crmRepos) {
    app.use('/api', crmRouter({ verifier: deps.verifier, orgRepo: deps.repo, crmRepos: deps.crmRepos }));
  }
  if (deps.aiService) {
    app.use(
      '/api',
      aiRouter({
        verifier: deps.verifier,
        orgRepo: deps.repo,
        aiService: deps.aiService,
        rateLimitPerMinute: deps.rateLimitPerMinute,
        rateLimitStoreFactory: deps.rateLimitStoreFactory,
      }),
    );
  }
  if (deps.approvalService) {
    app.use(
      '/api',
      approvalRouter({
        verifier: deps.verifier,
        orgRepo: deps.repo,
        approvalService: deps.approvalService,
      }),
    );
  }
  if (deps.automationService) {
    app.use(
      '/api',
      automationRouter({
        verifier: deps.verifier,
        orgRepo: deps.repo,
        automationService: deps.automationService,
      }),
    );
  }
  if (deps.integrationsDeps) {
    app.use(
      '/api',
      integrationsRouter({
        verifier: deps.verifier,
        orgRepo: deps.repo,
        ...deps.integrationsDeps,
      }),
    );
  }
  if (deps.analyticsDeps) {
    app.use(
      '/api',
      analyticsRouter({
        verifier: deps.verifier,
        orgRepo: deps.repo,
        ...deps.analyticsDeps,
      }),
    );
  }
  if (deps.notificationsExtrasDeps) {
    app.use(
      '/api',
      notificationsExtrasRouter({
        verifier: deps.verifier,
        orgRepo: deps.repo,
        ...deps.notificationsExtrasDeps,
      }),
    );
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found', message: 'Route not found' });
  });
  app.use(errorHandler);
  return app;
}
