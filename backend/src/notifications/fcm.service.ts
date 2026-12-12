import { createHash } from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { z } from 'zod';
import { getFirebaseApp } from '../firebase/admin.js';
import { decryptToken, encryptToken } from '../integrations/token-crypto.js';
import type { AuditLogWriter } from '../repositories/crm.repositories.js';

export const fcmTokenSchema = z
  .object({
    token: z.string().trim().min(20).max(4096),
    platform: z.enum(['web', 'android']).default('web'),
  })
  .strict();

export const notificationPreferencesSchema = z
  .object({
    pushEnabled: z.boolean().default(true),
    invoiceOverdue: z.boolean().default(true),
    meetingReminder: z.boolean().default(true),
    dailyBriefing: z.boolean().default(true),
    taskDeadline: z.boolean().default(true),
  })
  .strict();

export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;

export interface FcmMessagingAdapter {
  sendMulticast(
    tokens: string[],
    payload: { title: string; body: string },
  ): Promise<{ successCount: number; invalidTokens: string[] }>;
}

const defaultMessagingAdapter: FcmMessagingAdapter = {
  async sendMulticast(tokens, payload) {
    const res = await getMessaging(getFirebaseApp()).sendEachForMulticast({
      tokens,
      notification: { title: payload.title, body: payload.body },
    });
    const invalidTokens: string[] = [];
    res.responses.forEach((r, idx) => {
      if (!r.success && r.error) {
        const code = r.error.code;
        if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
          invalidTokens.push(tokens[idx]);
        }
      }
    });
    return { successCount: res.successCount, invalidTokens };
  },
};

export class FcmService {
  constructor(
    private readonly db: Firestore,
    private readonly audit?: AuditLogWriter,
    private readonly messaging: FcmMessagingAdapter = defaultMessagingAdapter,
    private readonly encryptionKey: string = process.env.INTEGRATION_ENCRYPTION_KEY ?? '',
  ) {}

  private tokenDocId(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  async registerDeviceToken(
    uid: string,
    orgId: string,
    input: { token: string; platform: 'web' | 'android' },
  ): Promise<{ id: string; platform: string; encrypted: boolean }> {
    const id = this.tokenDocId(input.token);
    const useEncryption = this.encryptionKey.trim().length >= 16;
    const record: Record<string, unknown> = {
      platform: input.platform,
      orgId,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (useEncryption) {
      record.encryptedToken = encryptToken(input.token, this.encryptionKey);
    } else {
      record.token = input.token;
    }

    await this.db
      .collection('users')
      .doc(uid)
      .collection('fcm_tokens')
      .doc(id)
      .set(record);

    if (this.audit) {
      await this.audit
        .record(orgId, {
          actorUid: uid,
          action: 'fcm_token.register',
          targetType: 'fcm_token',
          targetId: id,
          details: { platform: input.platform, encrypted: useEncryption },
        })
        .catch(() => {});
    }
    return { id, platform: input.platform, encrypted: useEncryption };
  }

  async removeDeviceToken(uid: string, token: string): Promise<void> {
    const id = this.tokenDocId(token);
    await this.db.collection('users').doc(uid).collection('fcm_tokens').doc(id).delete();
  }

  async listDeviceTokens(uid: string): Promise<{ id: string; platform: string; token: string }[]> {
    const snap = await this.db.collection('users').doc(uid).collection('fcm_tokens').limit(20).get();
    const out: { id: string; platform: string; token: string }[] = [];
    for (const d of snap.docs) {
      const data = d.data();
      let token = '';
      if (typeof data.encryptedToken === 'string' && this.encryptionKey.trim().length >= 16) {
        try {
          token = decryptToken(data.encryptedToken, this.encryptionKey);
        } catch {
          token = '';
        }
      } else if (typeof data.token === 'string') {
        token = data.token;
      }
      if (token) {
        out.push({ id: d.id, platform: String(data.platform ?? 'web'), token });
      }
    }
    return out;
  }

  async getPreferences(uid: string): Promise<NotificationPreferences> {
    const snap = await this.db.collection('users').doc(uid).get();
    const raw = snap.exists ? snap.data()?.notificationPreferences : undefined;
    return notificationPreferencesSchema.parse(raw ?? {});
  }

  async updatePreferences(uid: string, prefs: NotificationPreferences): Promise<NotificationPreferences> {
    const valid = notificationPreferencesSchema.parse(prefs);
    await this.db
      .collection('users')
      .doc(uid)
      .set({ notificationPreferences: valid, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return valid;
  }

  async sendPushToUser(
    uid: string,
    payload: { title: string; body: string },
  ): Promise<{ delivered: number; cleanedInvalid: number; skippedByPreference?: boolean }> {
    const prefs = await this.getPreferences(uid);
    if (!prefs.pushEnabled) {
      return { delivered: 0, cleanedInvalid: 0, skippedByPreference: true };
    }

    const devices = await this.listDeviceTokens(uid);
    if (devices.length === 0) return { delivered: 0, cleanedInvalid: 0 };

    const tokens = devices.map((d) => d.token).filter(Boolean);
    const result = await this.messaging.sendMulticast(tokens, payload);

    for (const invalid of result.invalidTokens) {
      await this.removeDeviceToken(uid, invalid).catch(() => {});
    }

    return {
      delivered: result.successCount,
      cleanedInvalid: result.invalidTokens.length,
    };
  }
}
