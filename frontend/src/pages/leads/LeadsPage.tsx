import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PageShell } from '../../components/PageShell';
import { useOrg } from '../../organizations/OrgContext';
import { apiErrorMessage } from '../../services/api';
import { crmApi, type Lead } from '../../services/crm';

export function LeadsPage() {
  const { active } = useOrg();
  const canArchive = active?.role === 'owner' || active?.role === 'admin' || active?.role === 'manager';

  const [items, setItems] = useState<Lead[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [estimatedValue, setEstimatedValue] = useState('0');

  const load = useCallback(async (cursor?: string) => {
    setLoading(true);
    setError(null);
    try {
      const page = await crmApi.leads.list({ status: statusFilter || undefined, cursor, limit: 20 });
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
      await crmApi.leads.create({
        name,
        email,
        company: company || undefined,
        estimatedValue: Number(estimatedValue) || 0,
      });
      setName('');
      setEmail('');
      setCompany('');
      setEstimatedValue('0');
      setNotice('Lead created.');
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function onConvert(id: string) {
    setError(null);
    setNotice(null);
    try {
      await crmApi.leads.convert(id);
      setNotice('Lead converted to customer.');
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function onArchive(id: string) {
    try {
      await crmApi.leads.archive(id);
      setNotice('Lead archived.');
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  return (
    <PageShell title="Leads" subtitle="Sales pipeline, priority tracking, and lead-to-customer conversion">
      <form onSubmit={onCreate} className="mb-6 grid grid-cols-1 gap-2 sm:grid-cols-5">
        <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" placeholder="Lead name" value={name} onChange={(e) => setName(e.target.value)} required />
        <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" placeholder="Company" value={company} onChange={(e) => setCompany(e.target.value)} />
        <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" type="number" min="0" placeholder="Est. Value" value={estimatedValue} onChange={(e) => setEstimatedValue(e.target.value)} />
        <button className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500">Add Lead</button>
      </form>

      <div className="mb-4">
        <select className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="new">New</option>
          <option value="contacted">Contacted</option>
          <option value="qualified">Qualified</option>
          <option value="proposal">Proposal</option>
          <option value="won">Won</option>
          <option value="lost">Lost</option>
        </select>
      </div>

      {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}
      {notice && <p className="mb-3 text-sm text-emerald-400">{notice}</p>}

      {loading && items.length === 0 ? (
        <p className="text-sm text-slate-400">Loading leads…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-400">No leads found.</p>
      ) : (
        <ul className="divide-y divide-slate-800">
          {items.map((l) => (
            <li key={l.id} className="py-3 flex items-center justify-between text-sm">
              <div>
                <div className="font-medium text-white">{l.name} <span className="text-xs text-slate-400">(${l.estimatedValue.toLocaleString()})</span></div>
                <div className="text-slate-400">{l.email}{l.company ? ` • ${l.company}` : ''}</div>
              </div>
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs uppercase text-slate-300">{l.status}</span>
                {!l.convertedCustomerId && l.status !== 'lost' && (
                  <button type="button" onClick={() => void onConvert(l.id)} className="text-xs text-emerald-400 hover:text-emerald-300">Convert</button>
                )}
                {canArchive && l.status !== 'lost' && !l.convertedCustomerId && (
                  <button type="button" onClick={() => void onArchive(l.id)} className="text-xs text-amber-400 hover:text-amber-300">Archive</button>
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
