import { useCallback, useEffect, useState } from 'react';
import { Calendar, Link2, Mail, RefreshCw, Unlink } from 'lucide-react';
import { PageShell } from '../../components/PageShell';
import { useOrg } from '../../organizations/OrgContext';
import { api, apiErrorMessage } from '../../services/api';

interface IntegrationItem {
  id: string;
  provider: 'gmail' | 'google_calendar';
  accountEmail: string;
  scopes: string[];
  status: 'connected' | 'disconnected' | 'revoked' | 'error';
  lastSyncedAt?: string | null;
  lastError?: string | null;
}

export function IntegrationsPage() {
  const { active } = useOrg();
  const isAdmin = active?.role === 'owner' || active?.role === 'admin';

  const [oauthConfigured, setOauthConfigured] = useState<boolean | null>(null);
  const [items, setItems] = useState<IntegrationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ data: { oauthConfigured: boolean; items: IntegrationItem[] } }>('/integrations');
      setOauthConfigured(res.data.data.oauthConfigured);
      setItems(res.data.data.items);
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, active?.organization.id]);

  async function onConnect(provider: 'gmail' | 'google_calendar') {
    setBusy(provider);
    setError(null);
    try {
      const res = await api.post<{ data: { authUrl: string } }>(`/integrations/google/${provider}/connect`, {});
      window.location.assign(res.data.data.authUrl);
    } catch (e) {
      setError(apiErrorMessage(e));
      setBusy(null);
    }
  }

  async function onDisconnect(provider: 'gmail' | 'google_calendar') {
    setBusy(provider);
    setError(null);
    setNotice(null);
    try {
      await api.post(`/integrations/google/${provider}/disconnect`);
      setNotice(`${provider === 'gmail' ? 'Gmail' : 'Google Calendar'} disconnected.`);
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function onSync(provider: 'gmail' | 'google_calendar') {
    setBusy(`sync-${provider}`);
    setError(null);
    setNotice(null);
    try {
      const path = provider === 'gmail' ? '/integrations/gmail/sync' : '/integrations/calendar/sync';
      const res = await api.post<{ data: { syncedCount: number; skippedDuplicates: number } }>(path, {});
      setNotice(
        `Synced ${res.data.data.syncedCount} new record(s) (${res.data.data.skippedDuplicates} duplicates skipped).`,
      );
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const providers: {
    key: 'gmail' | 'google_calendar';
    title: string;
    description: string;
    icon: typeof Mail;
  }[] = [
    {
      key: 'gmail',
      title: 'Gmail',
      description: 'Read authorized inbox messages, sync threads, and send human-approved emails.',
      icon: Mail,
    },
    {
      key: 'google_calendar',
      title: 'Google Calendar',
      description: 'Check real calendar availability, sync events, and create approved meetings.',
      icon: Calendar,
    },
  ];

  return (
    <PageShell
      title="Integrations"
      subtitle="Connect organization-scoped Google OAuth 2.0 accounts for Gmail and Google Calendar"
    >
      {oauthConfigured === false && (
        <div className="mb-6 rounded-lg border border-amber-500/30 bg-amber-50 p-4 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          <div className="font-medium">Google OAuth Backend Credentials Not Configured</div>
          <p className="mt-1 opacity-90">
            Set <code>GOOGLE_OAUTH_CLIENT_ID</code>, <code>GOOGLE_OAUTH_CLIENT_SECRET</code>, <code>GOOGLE_OAUTH_REDIRECT_URI</code>, and <code>INTEGRATION_ENCRYPTION_KEY</code> in <code>backend/.env</code> to connect live Google accounts.
          </p>
        </div>
      )}

      {error && <p role="alert" className="mb-4 text-sm text-red-500 dark:text-red-400">{error}</p>}
      {notice && <p className="mb-4 text-sm text-emerald-600 dark:text-emerald-400">{notice}</p>}

      {loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading integrations…</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {providers.map(({ key, title, description, icon: Icon }) => {
            const record = items.find((i) => i.provider === key);
            const connected = record?.status === 'connected';
            const revoked = record?.status === 'revoked';

            return (
              <div
                key={key}
                className="rounded-xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950/60 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                      <Icon className="h-4 w-4 text-indigo-500" />
                      {title}
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                        connected
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : revoked
                            ? 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300'
                            : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {record?.status ?? 'disconnected'}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{description}</p>

                  {record && (
                    <div className="mt-3 space-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <div>Account: {record.accountEmail}</div>
                      <div>
                        Last sync: {record.lastSyncedAt ? new Date(record.lastSyncedAt).toLocaleString() : 'Never'}
                      </div>
                      {record.lastError && <div className="text-red-500">{record.lastError}</div>}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {connected && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void onSync(key)}
                      className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Sync Now
                    </button>
                  )}

                  {isAdmin && (!connected || revoked) && (
                    <button
                      type="button"
                      disabled={busy !== null || oauthConfigured === false}
                      onClick={() => void onConnect(key)}
                      className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      {revoked ? 'Reconnect' : 'Connect Google Account'}
                    </button>
                  )}

                  {isAdmin && connected && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void onDisconnect(key)}
                      className="flex items-center gap-1 rounded-lg border border-red-500/40 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                    >
                      <Unlink className="h-3.5 w-3.5" />
                      Disconnect
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </PageShell>
  );
}
