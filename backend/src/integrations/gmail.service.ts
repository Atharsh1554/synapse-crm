import type { Firestore } from 'firebase-admin/firestore';
import { google, type Auth } from 'googleapis';
import type { TenantContext } from '../auth/tenant.guard.js';
import type { AuditLogWriter, EmailRepository, IntegrationRepository } from '../repositories/crm.repositories.js';
import type { EmailDoc } from '../schemas/crm.schema.js';
import type { GoogleOAuthService } from './google-oauth.service.js';

export interface GmailClient {
  listMessages(params: { q?: string; maxResults?: number; pageToken?: string }): Promise<{
    messages: { id: string; threadId?: string }[];
    nextPageToken: string | null;
  }>;
  getMessage(id: string): Promise<{
    id: string;
    threadId?: string;
    from: string;
    to: string[];
    subject: string;
    bodyText: string;
  }>;
  createDraft(params: { to: string[]; subject: string; bodyText: string }): Promise<{ draftId: string }>;
  sendMessage(params: { to: string[]; subject: string; bodyText: string }): Promise<{
    messageId: string;
    threadId: string | null;
  }>;
}

function buildRawMime(to: string[], subject: string, bodyText: string): string {
  const raw = [`To: ${to.join(', ')}`, `Subject: ${subject}`, 'Content-Type: text/plain; charset="UTF-8"', '', bodyText].join('\r\n');
  return Buffer.from(raw, 'utf8').toString('base64url');
}

export function defaultGmailClientFactory(auth: Auth.OAuth2Client): GmailClient {
  const gmail = google.gmail({ version: 'v1', auth });
  return {
    async listMessages(params) {
      const res = await gmail.users.messages.list({
        userId: 'me',
        q: params.q,
        maxResults: params.maxResults ?? 20,
        pageToken: params.pageToken,
      });
      return {
        messages: (res.data.messages ?? []).filter((m): m is { id: string; threadId?: string } => Boolean(m.id)),
        nextPageToken: res.data.nextPageToken ?? null,
      };
    },
    async getMessage(id) {
      const res = await gmail.users.messages.get({ userId: 'me', id, format: 'full' });
      const headers = res.data.payload?.headers ?? [];
      const hdr = (name: string) => headers.find((h) => h.name?.toLowerCase() === name)?.value ?? '';
      const rawData = res.data.payload?.body?.data ?? res.data.payload?.parts?.[0]?.body?.data ?? '';
      const bodyText = rawData ? Buffer.from(rawData, 'base64url').toString('utf8') : (res.data.snippet ?? '');
      return {
        id,
        threadId: res.data.threadId ?? undefined,
        from: hdr('from') || 'unknown@example.com',
        to: hdr('to') ? hdr('to').split(',').map((s) => s.trim()).filter(Boolean) : ['me@example.com'],
        subject: hdr('subject') || '(No subject)',
        bodyText,
      };
    },
    async createDraft(params) {
      const res = await gmail.users.drafts.create({
        userId: 'me',
        requestBody: { message: { raw: buildRawMime(params.to, params.subject, params.bodyText) } },
      });
      return { draftId: res.data.id ?? '' };
    },
    async sendMessage(params) {
      const res = await gmail.users.messages.send({
        userId: 'me',
        requestBody: { raw: buildRawMime(params.to, params.subject, params.bodyText) },
      });
      return { messageId: res.data.id ?? '', threadId: res.data.threadId ?? null };
    },
  };
}

export class GmailIntegrationService {
  constructor(
    private readonly db: Firestore,
    private readonly oauth: GoogleOAuthService,
    private readonly emails: EmailRepository,
    private readonly integrations: IntegrationRepository,
    private readonly audit: AuditLogWriter,
    private readonly clientFactory: (auth: Auth.OAuth2Client) => GmailClient = defaultGmailClientFactory,
  ) {}

  private async getClient(orgId: string): Promise<GmailClient> {
    const auth = await this.oauth.getAuthorizedClient(orgId, 'gmail');
    return this.clientFactory(auth);
  }

  async syncInbox(
    ctx: TenantContext,
    opts: { q?: string; maxResults?: number; pageToken?: string } = {},
  ): Promise<{ syncedCount: number; skippedDuplicates: number; nextPageToken: string | null }> {
    const client = await this.getClient(ctx.orgId);
    try {
      const list = await client.listMessages({
        q: opts.q,
        maxResults: Math.min(opts.maxResults ?? 20, 50),
        pageToken: opts.pageToken,
      });

      let syncedCount = 0;
      let skippedDuplicates = 0;
      const emailCol = this.db.collection('organizations').doc(ctx.orgId).collection('emails');

      for (const item of list.messages) {
        const dup = await emailCol.where('gmailMessageId', '==', item.id).limit(1).get();
        if (!dup.empty) {
          skippedDuplicates++;
          continue;
        }
        const detail = await client.getMessage(item.id);
        await this.emails.create(ctx.orgId, ctx.actorUid, {
          direction: 'inbound',
          from: detail.from.replace(/.*<([^>]+)>.*/, '$1').trim() || 'unknown@example.com',
          to: detail.to.map((t) => t.replace(/.*<([^>]+)>.*/, '$1').trim()).filter(Boolean),
          subject: detail.subject.slice(0, 500),
          bodyText: detail.bodyText.slice(0, 100_000) || '(Empty body)',
          status: 'received',
          priority: 'normal',
          aiDrafted: false,
          gmailMessageId: detail.id,
          gmailThreadId: detail.threadId ?? null,
        });
        syncedCount++;
      }

      await this.integrations.updateSyncState(ctx.orgId, 'gmail', {
        syncCursor: list.nextPageToken,
        lastSyncedAt: new Date().toISOString(),
        lastError: null,
      });

      await this.audit.record(ctx.orgId, {
        actorUid: ctx.actorUid,
        action: 'gmail.sync',
        targetType: 'integration',
        targetId: 'gmail',
        details: { syncedCount, skippedDuplicates },
      });

      return { syncedCount, skippedDuplicates, nextPageToken: list.nextPageToken };
    } catch (err) {
      return this.oauth.handleProviderAuthFailure(ctx.orgId, 'gmail', err);
    }
  }

  async createDraft(ctx: TenantContext, params: { to: string[]; subject: string; bodyText: string }) {
    const client = await this.getClient(ctx.orgId);
    try {
      return await client.createDraft(params);
    } catch (err) {
      return this.oauth.handleProviderAuthFailure(ctx.orgId, 'gmail', err);
    }
  }

  /**
   * Sends an approved email via Gmail API. Must ONLY be invoked by ApprovalExecutionService
   * after explicit human approval.
   */
  async sendApprovedEmail(
    ctx: TenantContext,
    params: { to: string[]; subject: string; bodyText: string },
  ): Promise<{ messageId: string; threadId: string | null }> {
    const client = await this.getClient(ctx.orgId);
    try {
      return await client.sendMessage(params);
    } catch (err) {
      return this.oauth.handleProviderAuthFailure(ctx.orgId, 'gmail', err);
    }
  }

  listSyncedEmails(ctx: TenantContext, limit = 20): Promise<{ items: EmailDoc[]; nextCursor: string | null }> {
    return this.emails.list(ctx.orgId, { limit });
  }
}
