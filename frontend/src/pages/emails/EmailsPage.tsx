import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { PageShell } from '../../components/PageShell';
import { api, apiErrorMessage } from '../../services/api';

interface EmailItem {
  id: string;
  direction: string;
  from: string;
  to: string[];
  subject: string;
  status: string;
  priority: string;
  createdAt: string;
}

export function EmailsPage() {
  const [emails, setEmails] = useState<EmailItem[]>([]);
  const [gmailConnected, setGmailConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [intRes, emailRes] = await Promise.all([
        api.get<{ data: { items: { provider: string; status: string }[] } }>('/integrations'),
        api.get<{ data: { items: EmailItem[] } }>('/emails', { params: { limit: 30 } }),
      ]);
      setGmailConnected(
        intRes.data.data.items.some((i) => i.provider === 'gmail' && i.status === 'connected'),
      );
      setEmails(emailRes.data.data.items);
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSync() {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.post<{ data: { syncedCount: number } }>('/integrations/gmail/sync', {});
      setNotice(`Synced ${res.data.data.syncedCount} new email(s) from Gmail.`);
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setSyncing(false);
    }
  }

  return (
    <PageShell title="Emails" subtitle="Synchronized Gmail threads and approved outbound drafts">
      {!gmailConnected && (
        <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          Gmail is not connected. Connect your Google account in <strong>Settings → Integrations</strong> to sync live inbox messages and send approved emails.
        </div>
      )}

      {gmailConnected && (
        <div className="mb-4">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void onSync()}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {syncing ? 'Syncing…' : 'Sync Gmail Inbox'}
          </button>
        </div>
      )}

      {error && <p role="alert" className="mb-3 text-sm text-red-500 dark:text-red-400">{error}</p>}
      {notice && <p className="mb-3 text-sm text-emerald-600 dark:text-emerald-400">{notice}</p>}

      {loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading emails…</p>
      ) : emails.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">No email records in this organization.</p>
      ) : (
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {emails.map((e) => (
            <li key={e.id} className="py-3 flex items-center justify-between gap-4 text-sm">
              <div className="min-w-0">
                <div className="truncate font-medium text-slate-900 dark:text-white">{e.subject}</div>
                <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {e.direction === 'inbound' ? `From: ${e.from}` : `To: ${e.to.join(', ')}`} • {new Date(e.createdAt).toLocaleString()}
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {e.status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
