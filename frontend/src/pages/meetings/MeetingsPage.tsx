import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PageShell } from '../../components/PageShell';
import { apiErrorMessage } from '../../services/api';
import { crmApi, type Meeting } from '../../services/crm';

export function MeetingsPage() {
  const [items, setItems] = useState<Meeting[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');

  const load = useCallback(async (cursor?: string) => {
    setLoading(true);
    setError(null);
    try {
      const page = await crmApi.meetings.list({ cursor, limit: 20 });
      setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await crmApi.meetings.create({
        title,
        startTime: new Date(startTime).toISOString(),
        endTime: new Date(endTime).toISOString(),
      });
      setTitle('');
      setStartTime('');
      setEndTime('');
      setNotice('Meeting scheduled.');
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function onCancel(id: string) {
    try {
      await crmApi.meetings.cancel(id);
      setNotice('Meeting cancelled.');
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  return (
    <PageShell title="Meetings" subtitle="Schedule meetings with automatic conflict detection">
      <form onSubmit={onCreate} className="mb-6 grid grid-cols-1 gap-2 sm:grid-cols-4">
        <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" placeholder="Meeting title" value={title} onChange={(e) => setTitle(e.target.value)} required />
        <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" type="datetime-local" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
        <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" type="datetime-local" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
        <button className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500">Schedule</button>
      </form>

      {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}
      {notice && <p className="mb-3 text-sm text-emerald-400">{notice}</p>}

      {loading && items.length === 0 ? (
        <p className="text-sm text-slate-400">Loading meetings…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-400">No meetings scheduled.</p>
      ) : (
        <ul className="divide-y divide-slate-800">
          {items.map((m) => (
            <li key={m.id} className="py-3 flex items-center justify-between text-sm">
              <div>
                <div className="font-medium text-white">{m.title}</div>
                <div className="text-slate-400">{new Date(m.startTime).toLocaleString()} → {new Date(m.endTime).toLocaleString()}</div>
              </div>
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs uppercase text-slate-300">{m.status}</span>
                {m.status === 'scheduled' && (
                  <button type="button" onClick={() => void onCancel(m.id)} className="text-xs text-red-400 hover:text-red-300">Cancel</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {nextCursor && (
        <button type="button" onClick={() => void load(nextCursor)} className="mt-4 text-sm text-indigo-400 hover:text-indigo-300">
          Load more
        </button>
      )}
    </PageShell>
  );
}
