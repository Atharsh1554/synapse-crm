import { randomBytes } from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { google, type Auth } from 'googleapis';
import type { TenantContext } from '../auth/tenant.guard.js';
import { ConflictError, HttpError, UnauthorizedError, ValidationError } from '../common/errors.js';
import type { AuditLogWriter, IntegrationRepository } from '../repositories/crm.repositories.js';
import type { IntegrationDoc } from '../schemas/ai.schema.js';
import { decryptToken, encryptToken } from './token-crypto.js';

export type GoogleProviderType = IntegrationDoc['provider'];

export const GOOGLE_SCOPES: Record<GoogleProviderType, string[]> = {
  gmail: [
    'https://www.googleapis.com/auth/gmail.readonly',
    'https://www.googleapis.com/auth/gmail.compose',
    'https://www.googleapis.com/auth/gmail.send',
    'https://www.googleapis.com/auth/userinfo.email',
  ],
  google_calendar: [
    'https://www.googleapis.com/auth/calendar.readonly',
    'https://www.googleapis.com/auth/calendar.events',
    'https://www.googleapis.com/auth/userinfo.email',
  ],
};

export interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  allowedRedirectUris: string[];
  encryptionKey: string;
}

export interface OAuthTokenExchangeResult {
  refreshToken: string | null;
  accessToken: string | null;
  expiryDateMs: number | null;
  accountEmail: string;
  scopes: string[];
}

export interface GoogleOAuthAdapter {
  generateAuthUrl(params: { state: string; scopes: string[]; redirectUri: string }): string;
  exchangeCode(code: string, redirectUri: string): Promise<OAuthTokenExchangeResult>;
  createAuthorizedClient(refreshToken: string): Auth.OAuth2Client;
  revokeToken(refreshToken: string): Promise<void>;
}

export class DefaultGoogleOAuthAdapter implements GoogleOAuthAdapter {
  constructor(private readonly cfg: OAuthConfig) {}

  private newClient(redirectUri = this.cfg.redirectUri) {
    return new google.auth.OAuth2(this.cfg.clientId, this.cfg.clientSecret, redirectUri);
  }

  generateAuthUrl(params: { state: string; scopes: string[]; redirectUri: string }): string {
    return this.newClient(params.redirectUri).generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: params.scopes,
      state: params.state,
      include_granted_scopes: true,
    });
  }

  async exchangeCode(code: string, redirectUri: string): Promise<OAuthTokenExchangeResult> {
    const client = this.newClient(redirectUri);
    const { tokens } = await client.getToken(code);
    client.setCredentials(tokens);
    const oauth2 = google.oauth2({ version: 'v2', auth: client });
    const info = await oauth2.userinfo.get();
    const accountEmail = info.data.email;
    if (!accountEmail) {
      throw new ValidationError('Google account did not return an email address');
    }
    return {
      refreshToken: tokens.refresh_token ?? null,
      accessToken: tokens.access_token ?? null,
      expiryDateMs: tokens.expiry_date ?? null,
      accountEmail,
      scopes: tokens.scope ? tokens.scope.split(' ') : [],
    };
  }

  createAuthorizedClient(refreshToken: string): Auth.OAuth2Client {
    const client = this.newClient();
    client.setCredentials({ refresh_token: refreshToken });
    return client;
  }

  async revokeToken(refreshToken: string): Promise<void> {
    await this.newClient().revokeToken(refreshToken).catch(() => {});
  }
}

export class GoogleOAuthService {
  constructor(
    private readonly db: Firestore,
    private readonly integrations: IntegrationRepository,
    private readonly audit: AuditLogWriter,
    private readonly cfg: OAuthConfig,
    private readonly adapter: GoogleOAuthAdapter = new DefaultGoogleOAuthAdapter(cfg),
  ) {}

  isConfigured(): boolean {
    return Boolean(this.cfg.clientId && this.cfg.clientSecret && this.cfg.redirectUri && this.cfg.encryptionKey);
  }

  private assertConfigured(): void {
    if (!this.isConfigured()) {
      throw new HttpError(
        503,
        'Google OAuth is not configured on the backend. Set GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, GOOGLE_OAUTH_REDIRECT_URI, and INTEGRATION_ENCRYPTION_KEY.',
        'oauth_unconfigured',
      );
    }
  }

  async startAuthorization(
    ctx: TenantContext,
    provider: GoogleProviderType,
    redirectUri = this.cfg.redirectUri,
  ): Promise<{ authUrl: string; state: string }> {
    this.assertConfigured();
    if (!this.cfg.allowedRedirectUris.includes(redirectUri)) {
      throw new ValidationError('OAuth redirect URI is not in the allowlist');
    }

    const nonce = randomBytes(24).toString('hex');
    await this.db
      .collection('oauth_states')
      .doc(nonce)
      .set({
        orgId: ctx.orgId,
        userId: ctx.actorUid,
        provider,
        redirectUri,
        expiresAtMs: Date.now() + 10 * 60_000,
        createdAt: FieldValue.serverTimestamp(),
      });

    const authUrl = this.adapter.generateAuthUrl({
      state: nonce,
      scopes: GOOGLE_SCOPES[provider],
      redirectUri,
    });
    return { authUrl, state: nonce };
  }

  async handleCallback(params: { code: string; state: string; callerUid?: string; callerOrgId?: string }) {
    this.assertConfigured();
    const stateRef = this.db.collection('oauth_states').doc(params.state);

    const stateData = await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(stateRef);
      if (!snap.exists) throw new UnauthorizedError('Invalid or already used OAuth state');
      const data = snap.data()!;
      tx.delete(stateRef);
      return data;
    });

    if (typeof stateData.expiresAtMs !== 'number' || stateData.expiresAtMs <= Date.now()) {
      throw new UnauthorizedError('OAuth state has expired');
    }
    if (params.callerUid && stateData.userId !== params.callerUid) {
      throw new UnauthorizedError('OAuth state does not match authenticated user');
    }
    if (params.callerOrgId && stateData.orgId !== params.callerOrgId) {
      throw new UnauthorizedError('OAuth state does not match active organization');
    }

    const orgId = String(stateData.orgId);
    const userId = String(stateData.userId);
    const provider = stateData.provider as GoogleProviderType;
    const redirectUri = String(stateData.redirectUri);

    const exchanged = await this.adapter.exchangeCode(params.code, redirectUri);
    if (!exchanged.refreshToken) {
      throw new ConflictError('Google did not return a refresh token; revoke prior grant and retry with consent');
    }

    const encryptedRefreshToken = encryptToken(exchanged.refreshToken, this.cfg.encryptionKey);
    const saved = await this.integrations.upsert(orgId, userId, {
      provider,
      accountEmail: exchanged.accountEmail,
      scopes: exchanged.scopes.length > 0 ? exchanged.scopes : GOOGLE_SCOPES[provider],
      status: 'connected',
      encryptedRefreshToken,
      tokenExpiresAt: exchanged.expiryDateMs ? new Date(exchanged.expiryDateMs).toISOString() : null,
      lastError: null,
    });

    await this.audit.record(orgId, {
      actorUid: userId,
      action: 'integration.connect',
      targetType: 'integration',
      targetId: provider,
      details: { accountEmail: exchanged.accountEmail },
    });

    return saved;
  }

  async getAuthorizedClient(orgId: string, provider: GoogleProviderType): Promise<Auth.OAuth2Client> {
    this.assertConfigured();
    const doc = await this.integrations.getWithSecretsServerOnly(orgId, provider);
    if (!doc || doc.status !== 'connected' || !doc.encryptedRefreshToken) {
      throw new ConflictError(`${provider} integration is not connected for this organization`);
    }
    const refreshToken = decryptToken(doc.encryptedRefreshToken, this.cfg.encryptionKey);
    return this.adapter.createAuthorizedClient(refreshToken);
  }

  async handleProviderAuthFailure(orgId: string, provider: GoogleProviderType, err: unknown): Promise<never> {
    const msg = err instanceof Error ? err.message : 'Google API authorization failed';
    const isRevoked = /invalid_grant|revoked|unauthorized|401/i.test(msg);
    if (isRevoked) {
      await this.integrations
        .updateSyncState(orgId, provider, {
          status: 'revoked',
          lastError: 'Google authorization was revoked or expired. Reconnect required.',
        })
        .catch(() => {});
      throw new UnauthorizedError(`${provider} authorization was revoked or expired. Please reconnect.`);
    }
    await this.integrations.updateSyncState(orgId, provider, { lastError: msg.slice(0, 300) }).catch(() => {});
    throw err instanceof Error ? err : new Error(msg);
  }

  async disconnect(ctx: TenantContext, provider: GoogleProviderType): Promise<void> {
    const doc = await this.integrations.getWithSecretsServerOnly(ctx.orgId, provider);
    if (doc?.encryptedRefreshToken && this.cfg.encryptionKey) {
      try {
        const token = decryptToken(doc.encryptedRefreshToken, this.cfg.encryptionKey);
        await this.adapter.revokeToken(token);
      } catch {
        // Best-effort revocation; always disconnect locally
      }
    }
    await this.integrations.disconnect(ctx.orgId, provider);
    await this.audit.record(ctx.orgId, {
      actorUid: ctx.actorUid,
      action: 'integration.disconnect',
      targetType: 'integration',
      targetId: provider,
    });
  }
}
