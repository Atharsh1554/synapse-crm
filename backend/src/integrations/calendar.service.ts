import type { Firestore } from 'firebase-admin/firestore';
import { google, type Auth } from 'googleapis';
import type { TenantContext } from '../auth/tenant.guard.js';
import type { AuditLogWriter, IntegrationRepository, MeetingRepository } from '../repositories/crm.repositories.js';
import type { GoogleOAuthService } from './google-oauth.service.js';

export interface CalendarEventItem {
  id: string;
  summary: string;
  description?: string | null;
  startTime: string;
  endTime: string;
  attendees: string[];
  htmlLink?: string | null;
  status?: string;
}

export interface CalendarClient {
  listEvents(params: { timeMin?: string; timeMax?: string; syncToken?: string; maxResults?: number }): Promise<{
    events: CalendarEventItem[];
    nextSyncToken: string | null;
  }>;
  getFreeBusy(params: { timeMin: string; timeMax: string }): Promise<{ start: string; end: string }[]>;
  createEvent(params: {
    summary: string;
    description?: string;
    startTime: string;
    endTime: string;
    attendees?: string[];
  }): Promise<{ eventId: string; htmlLink: string | null }>;
  updateEvent(
    eventId: string,
    params: { summary?: string; description?: string; startTime?: string; endTime?: string },
  ): Promise<{ eventId: string }>;
  cancelEvent(eventId: string): Promise<void>;
}

export function defaultCalendarClientFactory(auth: Auth.OAuth2Client): CalendarClient {
  const calendar = google.calendar({ version: 'v3', auth });
  return {
    async listEvents(params) {
      const res = await calendar.events.list({
        calendarId: 'primary',
        singleEvents: true,
        timeMin: params.syncToken ? undefined : params.timeMin,
        timeMax: params.syncToken ? undefined : params.timeMax,
        syncToken: params.syncToken,
        maxResults: params.maxResults ?? 50,
      });
      const events: CalendarEventItem[] = (res.data.items ?? [])
        .filter((e) => Boolean(e.id && (e.start?.dateTime || e.start?.date)))
        .map((e) => ({
          id: e.id!,
          summary: e.summary ?? 'Untitled Event',
          description: e.description ?? null,
          startTime: e.start?.dateTime ?? `${e.start?.date}T00:00:00.000Z`,
          endTime: e.end?.dateTime ?? `${e.end?.date}T23:59:59.000Z`,
          attendees: (e.attendees ?? []).map((a) => a.email).filter((x): x is string => Boolean(x)),
          htmlLink: e.htmlLink ?? null,
          status: e.status ?? 'confirmed',
        }));
      return { events, nextSyncToken: res.data.nextSyncToken ?? null };
    },
    async getFreeBusy(params) {
      const res = await calendar.freebusy.query({
        requestBody: {
          timeMin: params.timeMin,
          timeMax: params.timeMax,
          items: [{ id: 'primary' }],
        },
      });
      const busy = res.data.calendars?.primary?.busy ?? [];
      return busy
        .filter((b): b is { start: string; end: string } => Boolean(b.start && b.end))
        .map((b) => ({ start: b.start, end: b.end }));
    },
    async createEvent(params) {
      const res = await calendar.events.insert({
        calendarId: 'primary',
        requestBody: {
          summary: params.summary,
          description: params.description,
          start: { dateTime: params.startTime },
          end: { dateTime: params.endTime },
          attendees: (params.attendees ?? []).map((email) => ({ email })),
        },
      });
      return { eventId: res.data.id ?? '', htmlLink: res.data.htmlLink ?? null };
    },
    async updateEvent(eventId, params) {
      await calendar.events.patch({
        calendarId: 'primary',
        eventId,
        requestBody: {
          summary: params.summary,
          description: params.description,
          ...(params.startTime ? { start: { dateTime: params.startTime } } : {}),
          ...(params.endTime ? { end: { dateTime: params.endTime } } : {}),
        },
      });
      return { eventId };
    },
    async cancelEvent(eventId) {
      await calendar.events.delete({ calendarId: 'primary', eventId });
    },
  };
}

export class GoogleCalendarIntegrationService {
  constructor(
    private readonly db: Firestore,
    private readonly oauth: GoogleOAuthService,
    private readonly meetings: MeetingRepository,
    private readonly integrations: IntegrationRepository,
    private readonly audit: AuditLogWriter,
    private readonly clientFactory: (auth: Auth.OAuth2Client) => CalendarClient = defaultCalendarClientFactory,
  ) {}

  private async getClient(orgId: string): Promise<CalendarClient> {
    const auth = await this.oauth.getAuthorizedClient(orgId, 'google_calendar');
    return this.clientFactory(auth);
  }

  async syncEvents(
    ctx: TenantContext,
    opts: { timeMin?: string; timeMax?: string; syncToken?: string } = {},
  ): Promise<{ syncedCount: number; skippedDuplicates: number; nextSyncToken: string | null }> {
    const client = await this.getClient(ctx.orgId);
    try {
      const res = await client.listEvents({
        timeMin: opts.timeMin ?? new Date().toISOString(),
        timeMax: opts.timeMax,
        syncToken: opts.syncToken,
      });

      let syncedCount = 0;
      let skippedDuplicates = 0;
      const mtgCol = this.db.collection('organizations').doc(ctx.orgId).collection('meetings');

      for (const ev of res.events) {
        if (ev.status === 'cancelled') continue;
        const dup = await mtgCol.where('googleEventId', '==', ev.id).limit(1).get();
        if (!dup.empty) {
          skippedDuplicates++;
          continue;
        }
        await this.meetings.create(ctx.orgId, ctx.actorUid, {
          title: ev.summary.slice(0, 255),
          description: ev.description ?? null,
          startTime: ev.startTime,
          endTime: ev.endTime,
          attendees: ev.attendees.slice(0, 50),
          meetingLink: ev.htmlLink ?? null,
          googleEventId: ev.id,
          status: 'scheduled',
        });
        syncedCount++;
      }

      await this.integrations.updateSyncState(ctx.orgId, 'google_calendar', {
        syncCursor: res.nextSyncToken,
        lastSyncedAt: new Date().toISOString(),
        lastError: null,
      });

      await this.audit.record(ctx.orgId, {
        actorUid: ctx.actorUid,
        action: 'calendar.sync',
        targetType: 'integration',
        targetId: 'google_calendar',
        details: { syncedCount, skippedDuplicates },
      });

      return { syncedCount, skippedDuplicates, nextSyncToken: res.nextSyncToken };
    } catch (err) {
      return this.oauth.handleProviderAuthFailure(ctx.orgId, 'google_calendar', err);
    }
  }

  async getAvailability(ctx: TenantContext, timeMin: string, timeMax: string) {
    const client = await this.getClient(ctx.orgId);
    try {
      return await client.getFreeBusy({ timeMin, timeMax });
    } catch (err) {
      return this.oauth.handleProviderAuthFailure(ctx.orgId, 'google_calendar', err);
    }
  }

  async createApprovedEvent(
    ctx: TenantContext,
    params: { summary: string; description?: string; startTime: string; endTime: string; attendees?: string[] },
  ) {
    const client = await this.getClient(ctx.orgId);
    try {
      return await client.createEvent(params);
    } catch (err) {
      return this.oauth.handleProviderAuthFailure(ctx.orgId, 'google_calendar', err);
    }
  }

  async updateApprovedEvent(
    ctx: TenantContext,
    eventId: string,
    params: { summary?: string; description?: string; startTime?: string; endTime?: string },
  ) {
    const client = await this.getClient(ctx.orgId);
    try {
      return await client.updateEvent(eventId, params);
    } catch (err) {
      return this.oauth.handleProviderAuthFailure(ctx.orgId, 'google_calendar', err);
    }
  }

  async cancelApprovedEvent(ctx: TenantContext, eventId: string) {
    const client = await this.getClient(ctx.orgId);
    try {
      await client.cancelEvent(eventId);
    } catch (err) {
      return this.oauth.handleProviderAuthFailure(ctx.orgId, 'google_calendar', err);
    }
  }
}
