import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PageShell } from '../../components/PageShell';
import { useOrg } from '../../organizations/OrgContext';
import { apiErrorMessage } from '../../services/api';
import { crmApi, type Task } from '../../services/crm';

export function TasksPage() {
  const { active } = useOrg();
  const canDelete = active?.role === 'owner' || active?.role === 'admin' || active?.role === 'manager';

  const [items, setItems] = useState<Task[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<Task['priority']>('medium');

  const load = useCallback(async (cursor?: string) => {
    setLoading(true);
    setError(null);
    try {
      const page = await crmApi.tasks.list({ status: statusFilter || undefined, cursor, limit: 20 });
      setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await crmApi.tasks.create({ title, priority });
      setTitle('');
      setNotice('Task created.');
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function onToggleDone(task: Task) {
    try {
      await crmApi.tasks.update(task.id, { status: task.status === 'done' ? 'todo' : 'done' });
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function onDelete(id: string) {
    try {
      await crmApi.tasks.remove(id);
      setNotice('Task deleted.');
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  return (
    <PageShell title="Tasks" subtitle="Follow-ups, priorities, and team action items">
      <form onSubmit={onCreate} className="mb-6 flex flex-wrap gap-2">
        <input className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" placeholder="Task title" value={title} onChange={(e) => setTitle(e.target.value)} required />
        <select className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-sm" value={priority} onChange={(e) => setPriority(e.target.value as Task['priority'])}>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
          <option value="urgent">Urgent</option>
        </select>
        <button className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500">Add Task</button>
      </form>

      <div className="mb-4">
        <select className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="todo">To do</option>
          <option value="in_progress">In progress</option>
          <option value="done">Done</option>
          <option value="blocked">Blocked</option>
        </select>
      </div>

      {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}
      {notice && <p className="mb-3 text-sm text-emerald-400">{notice}</p>}

      {loading && items.length === 0 ? (
        <p className="text-sm text-slate-400">Loading tasks…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-400">No tasks found.</p>
      ) : (
        <ul className="divide-y divide-slate-800">
          {items.map((t) => (
            <li key={t.id} className="py-3 flex items-center justify-between text-sm">
              <div className="flex items-center gap-3">
                <input type="checkbox" checked={t.status === 'done'} onChange={() => void onToggleDone(t)} />
                <span className={t.status === 'done' ? 'line-through text-slate-500' : 'text-white'}>{t.title}</span>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-xs uppercase text-slate-300">{t.priority}</span>
              </div>
              {canDelete && (
                <button type="button" onClick={() => void onDelete(t.id)} className="text-xs text-red-400 hover:text-red-300">Delete</button>
              )}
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
