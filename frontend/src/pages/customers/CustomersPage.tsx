import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PageShell } from '../../components/PageShell';
import { useOrg } from '../../organizations/OrgContext';
import { apiErrorMessage } from '../../services/api';
import { crmApi, type Customer, type Interaction } from '../../services/crm';

export function CustomersPage() {
  const { active } = useOrg();
  const canArchive = active?.role === 'owner' || active?.role === 'admin' || active?.role === 'manager';

  const [items, setItems] = useState<Customer[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [note, setNote] = useState('');

  const load = useCallback(async (cursor?: string) => {
    setLoading(true);
    setError(null);
    try {
      const page = await crmApi.customers.list({
        status: statusFilter || undefined,
        search: search || undefined,
        cursor,
        limit: 20,
      });
      setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await crmApi.customers.create({ name, email, company: company || undefined });
      setName('');
      setEmail('');
      setCompany('');
      setNotice('Customer created.');
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function openInteractions(id: string) {
    setSelectedId(id);
    try {
      const res = await crmApi.customers.interactions(id);
      setInteractions(res.items);
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function addNote(e: FormEvent) {
    e.preventDefault();
    if (!selectedId || !note.trim()) return;
    try {
      await crmApi.interactions.create({ customerId: selectedId, type: 'note', summary: note });
      setNote('');
      await openInteractions(selectedId);
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function onArchive(id: string) {
    try {
      await crmApi.customers.archive(id);
      setNotice('Customer archived.');
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  return (
    <PageShell title="Customers" subtitle="Manage accounts, search, and interaction history">
      <form onSubmit={onCreate} className="mb-6 grid grid-cols-1 gap-2 sm:grid-cols-4">
        <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} required />
        <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" placeholder="Company (optional)" value={company} onChange={(e) => setCompany(e.target.value)} />
        <button className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500">Add Customer</button>
      </form>

      <div className="mb-4 flex flex-wrap gap-2">
        <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm" placeholder="Search name, email, company..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="vip">VIP</option>
          <option value="inactive">Inactive</option>
          <option value="churned">Churned</option>
        </select>
      </div>

      {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}
      {notice && <p className="mb-3 text-sm text-emerald-400">{notice}</p>}

      {loading && items.length === 0 ? (
        <p className="text-sm text-slate-400">Loading customers…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-400">No customers found.</p>
      ) : (
        <ul className="divide-y divide-slate-800">
          {items.map((c) => (
            <li key={c.id} className="py-3 flex items-center justify-between text-sm">
              <div>
                <div className="font-medium text-white">{c.name}</div>
                <div className="text-slate-400">{c.email}{c.company ? ` • ${c.company}` : ''}</div>
              </div>
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs uppercase text-slate-300">{c.status}</span>
                <button type="button" onClick={() => void openInteractions(c.id)} className="text-xs text-indigo-400 hover:text-indigo-300">History</button>
                {canArchive && c.status !== 'inactive' && (
                  <button type="button" onClick={() => void onArchive(c.id)} className="text-xs text-amber-400 hover:text-amber-300">Archive</button>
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

      {selectedId && (
        <div className="mt-6 border-t border-slate-800 pt-4">
          <h2 className="text-sm font-semibold text-white mb-2">Interaction History</h2>
          <form onSubmit={addNote} className="flex gap-2 mb-3">
            <input className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm" placeholder="Log a note..." value={note} onChange={(e) => setNote(e.target.value)} required />
            <button className="rounded-lg bg-slate-800 px-3 py-1.5 text-sm text-white hover:bg-slate-700">Log Note</button>
          </form>
          {interactions.length === 0 ? (
            <p className="text-xs text-slate-400">No interactions recorded yet.</p>
          ) : (
            <ul className="space-y-1 text-xs text-slate-300">
              {interactions.map((i) => (
                <li key={i.id}>[{i.type}] {i.summary} — <span className="text-slate-500">{new Date(i.occurredAt).toLocaleString()}</span></li>
              ))}
            </ul>
          )}
        </div>
      )}
    </PageShell>
  );
}
