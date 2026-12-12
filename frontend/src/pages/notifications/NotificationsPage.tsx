import { useCallback, useEffect, useState } from 'react';
import { CheckCheck } from 'lucide-react';
import { PageShell } from '../../components/PageShell';
import { api, apiErrorMessage } from '../../services/api';
import { crmApi, type NotificationItem } from '../../services/crm';

interface NotificationPreferences {
  pushEnabled: boolean;
  invoiceOverdue: boolean;
  meetingReminder: boolean;
  dailyBriefing: boolean;
  taskDeadline: boolean;
}

export function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [page, prefRes] = await Promise.all([
        crmApi.notifications.list({ limit: 30 }),
        api.get<{ data: NotificationPreferences }>('/notifications/preferences'),
      ]);
      setItems(page.items);
      setPrefs(prefRes.data.data);
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onMarkRead(id: string) {
    try {
      await crmApi.notifications.markRead(id);
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function onMarkAllRead() {
    try {
      await api.post('/notifications/read-all');
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function onTogglePref(key: keyof NotificationPreferences) {
    if (!prefs) return;
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    try {
      await api.put('/notifications/preferences', next);
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  return (
    <PageShell title="Notifications" subtitle="Alerts, reminders, and push notification preferences">
      {prefs && (
        <div className="mb-6 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="text-xs font-semibold text-slate-900 dark:text-white mb-2">Notification Preferences</div>
          <div className="flex flex-wrap gap-4 text-xs text-slate-700 dark:text-slate-300">
            {(
              [
                ['pushEnabled', 'Push (FCM)'],
                ['invoiceOverdue', 'Overdue Invoices'],
                ['meetingReminder', 'Meeting Reminders'],
                ['dailyBriefing', 'Daily Briefings'],
                ['taskDeadline', 'Task Deadlines'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={prefs[k]} onChange={() => void onTogglePref(k)} />
                {label}
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="mb-4 flex justify-end">
        <button
          type="button"
          onClick={() => void onMarkAllRead()}
          className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <CheckCheck className="h-3.5 w-3.5" />
          Mark all as read
        </button>
      </div>

      {error && <p role="alert" className="mb-3 text-sm text-red-500 dark:text-red-400">{error}</p>}
      {loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading notifications…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">You have no notifications.</p>
      ) : (
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {items.map((n) => (
            <li key={n.id} className="py-3 flex items-center justify-between text-sm">
              <div>
                <div className={`font-medium ${n.read ? 'text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                  {n.title}
                </div>
                <div className="text-slate-500 dark:text-slate-400">{n.body}</div>
              </div>
              {!n.read && (
                <button
                  type="button"
                  onClick={() => void onMarkRead(n.id)}
                  className="text-xs text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Mark read
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
