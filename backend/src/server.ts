import { createApp } from './app.js';
import { env } from './config/env.js';
import { validateProductionSecrets } from './config/secrets.js';
import { adminDb, FirebaseAppCheckVerifier } from './firebase/admin.js';
import { initRateLimitStore } from './middleware/rate-limit.js';
import { FirebaseTokenVerifier, FirebaseUserDirectory } from './firebase/firebase.auth.js';
import {
  FirestoreAgentLogRepository,
  FirestoreAiConversationRepository,
  FirestoreApprovalRepository,
  FirestoreAuditLogRepository,
  FirestoreAutomationRuleRepository,
  FirestoreIntegrationRepository,
} from './firebase/firestore.ai.repository.js';
import {
  FirestoreCustomerRepository,
  FirestoreEmailRepository,
  FirestoreInteractionRepository,
  FirestoreInvoiceRepository,
  FirestoreLeadRepository,
  FirestoreMeetingRepository,
  FirestoreNotificationRepository,
  FirestorePaymentRepository,
  FirestoreTaskRepository,
} from './firebase/firestore.crm.repository.js';
import { FirestoreOrganizationRepository } from './firebase/firestore.organization.repository.js';
import { FirestoreUsageRepository } from './firebase/firestore.usage.repository.js';
import { FirestoreAiIdempotencyRepository } from './firebase/firestore.ai-idempotency.repository.js';
import { CrmService } from './crm/crm.service.js';
import { ApprovalExecutionService } from './approvals/approval.execution.service.js';
import { AutomationService } from './automation/automation.service.js';
import { GoogleOAuthService } from './integrations/google-oauth.service.js';
import { GmailIntegrationService } from './integrations/gmail.service.js';
import { GoogleCalendarIntegrationService } from './integrations/calendar.service.js';
import { AnalyticsService } from './analytics/analytics.service.js';
import { DailyBriefingService } from './analytics/briefing.service.js';
import { FcmService } from './notifications/fcm.service.js';
import { GeminiProvider } from './ai/providers/gemini.provider.js';
import { OpenAiProvider } from './ai/providers/openai.provider.js';
import { ModelRouter } from './ai/router/model-router.js';
import { ProviderRegistry } from './ai/router/provider-registry.js';
import { AiService } from './ai/services/ai.service.js';
import { AiUsageService } from './ai/usage/usage.service.js';
import { createDefaultToolRegistry } from './ai/tools/tool-registry.js';
import { EmailSpecializedAgent } from './ai/agents/email.agent.js';
import { InvoiceSpecializedAgent } from './ai/agents/invoice.agent.js';
import { SchedulerSpecializedAgent } from './ai/agents/scheduler.agent.js';
import { BiSpecializedAgent } from './ai/agents/bi.agent.js';

const db = adminDb();
const orgRepo = new FirestoreOrganizationRepository(db);
const auditRepo = new FirestoreAuditLogRepository(db);
const emailRepo = new FirestoreEmailRepository(db);
const approvalRepo = new FirestoreApprovalRepository(db);
const agentLogRepo = new FirestoreAgentLogRepository(db);

const crmRepos = {
  orgs: orgRepo,
  customers: new FirestoreCustomerRepository(db),
  leads: new FirestoreLeadRepository(db),
  interactions: new FirestoreInteractionRepository(db),
  invoices: new FirestoreInvoiceRepository(db),
  payments: new FirestorePaymentRepository(db),
  meetings: new FirestoreMeetingRepository(db),
  tasks: new FirestoreTaskRepository(db),
  notifications: new FirestoreNotificationRepository(db),
  audit: auditRepo,
};

const crmService = new CrmService(crmRepos);
const integrationRepo = new FirestoreIntegrationRepository(db);
const redirectUri = process.env.GOOGLE_OAUTH_REDIRECT_URI || 'http://localhost:4000/api/integrations/google/callback';

const oauthService = new GoogleOAuthService(db, integrationRepo, auditRepo, {
  clientId: process.env.GOOGLE_OAUTH_CLIENT_ID || '',
  clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET || '',
  redirectUri,
  allowedRedirectUris: [redirectUri],
  encryptionKey: process.env.INTEGRATION_ENCRYPTION_KEY || '',
});

const gmailService = new GmailIntegrationService(db, oauthService, emailRepo, integrationRepo, auditRepo);
const calendarService = new GoogleCalendarIntegrationService(
  db,
  oauthService,
  crmRepos.meetings,
  integrationRepo,
  auditRepo,
);

const approvalService = new ApprovalExecutionService(
  approvalRepo,
  crmService,
  emailRepo,
  auditRepo,
  orgRepo,
  integrationRepo,
  gmailService,
  calendarService,
);
const toolRegistry = createDefaultToolRegistry({ crmService, emails: emailRepo });

const agentDeps = {
  tools: toolRegistry,
  approvals: approvalRepo,
  agentLogs: agentLogRepo,
  integrations: integrationRepo,
  calendar: calendarService,
};
const specializedAgents = {
  'email.agent': new EmailSpecializedAgent(agentDeps),
  'invoice.agent': new InvoiceSpecializedAgent(agentDeps),
  'scheduler.agent': new SchedulerSpecializedAgent(agentDeps),
  'bi.agent': new BiSpecializedAgent(agentDeps),
};

const registry = new ProviderRegistry();
registry.register(new GeminiProvider(env.geminiApiKey));
if (process.env.FREE_TIER_MODE !== 'true') {
  registry.register(new OpenAiProvider(env.openaiApiKey));
}

const automationService = new AutomationService(
  agentLogRepo,
  approvalRepo,
  new FirestoreAutomationRuleRepository(db),
  integrationRepo,
  auditRepo,
  registry,
);

const aiService = new AiService({
  conversations: new FirestoreAiConversationRepository(db),
  agentLogs: agentLogRepo,
  usage: new AiUsageService(new FirestoreUsageRepository(db)),
  router: new ModelRouter(registry),
  registry,
  idempotency: new FirestoreAiIdempotencyRepository(db),
  specializedAgents,
});

const analyticsService = new AnalyticsService(db);
const briefingService = new DailyBriefingService(db, analyticsService);
const fcmService = new FcmService(db, auditRepo, undefined, process.env.INTEGRATION_ENCRYPTION_KEY);

const secretReport = validateProductionSecrets();
if (secretReport.warnings.length > 0) {
  console.warn(JSON.stringify({ ts: new Date().toISOString(), level: 'warn', component: 'secrets', warnings: secretReport.warnings }));
}

async function startServer() {
  const rateLimitHandle = await initRateLimitStore();

  const app = createApp({
    verifier: new FirebaseTokenVerifier(),
    repo: orgRepo,
    directory: new FirebaseUserDirectory(),
    crmRepos,
    aiService,
    approvalService,
    automationService,
    integrationsDeps: {
      integrationsRepo: integrationRepo,
      oauthService,
      gmailService,
      calendarService,
      emailRepo,
    },
    analyticsDeps: {
      analyticsService,
      briefingService,
    },
    notificationsExtrasDeps: {
      notifications: crmRepos.notifications,
      fcmService,
    },
    corsOrigins: env.corsOrigin.split(',').map((s) => s.trim()).filter(Boolean),
    rateLimitStoreFactory: rateLimitHandle.storeFactory,
    appCheck: {
      verifier: new FirebaseAppCheckVerifier(),
      enforced: process.env.APP_CHECK_ENFORCED === 'true',
    },
    readinessCheck: async () => {
      await db.collection('organizations').limit(1).get();
      return rateLimitHandle.ping();
    },
  });

  const server = app.listen(env.port, () => {
    console.log(`Synapse backend listening on http://localhost:${env.port}`);
    console.log(`AI providers configured: ${registry.listConfigured().join(', ') || 'none'}`);
    console.log(`Rate limit store: ${rateLimitHandle.isRedisBacked ? 'redis' : 'in-memory'}`);
    console.log(`Firebase App Check enforced: ${process.env.APP_CHECK_ENFORCED === 'true'}`);
  });

  function shutdown(signal: string) {
    console.log(`Received ${signal}, closing HTTP server...`);
    server.close(async () => {
      await rateLimitHandle.close().catch(() => {});
      console.log('HTTP server closed cleanly.');
      process.exit(0);
    });
    setTimeout(() => {
      console.error('Forced shutdown after timeout.');
      process.exit(1);
    }, 10_000).unref();
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start Synapse backend:', err);
  process.exit(1);
});
