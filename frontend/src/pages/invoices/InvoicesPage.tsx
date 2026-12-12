import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PageShell } from '../../components/PageShell';
import { useOrg } from '../../organizations/OrgContext';
import { apiErrorMessage } from '../../services/api';
import { crmApi, type Customer, type Invoice } from '../../services/crm';

export function InvoicesPage() {
  const { active } = useOrg();
  const canManage = active?.role === 'owner' || active?.role === 'admin' || active?.role === 'manager';
  const canCancel = active?.role === 'owner' || active?.role === 'admin';

  const [items, setItems] = useState<Invoice[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [customerId, setCustomerId] = useState('');
  const [description, setDescription] = useState('Consulting services');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('500');
  const [taxRate, setTaxRate] = useState('10');
  const [dueDate, setDueDate] = useState(() => new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10));

  const load = useCallback(async (cursor?: string) => {
    setLoading(true);
    setError(null);
    try {
      const [invPage, custPage] = await Promise.all([
        crmApi.invoices.list({ cursor, limit: 20 }),
        cursor ? Promise.resolve(null) : crmApi.customers.list({ limit: 50 }),
      ]);
      setItems((prev) => (cursor ? [...prev, ...invPage.items] : invPage.items));
      setNextCursor(invPage.nextCursor);
      if (custPage) {
        setCustomers(custPage.items);
        if (!customerId && custPage.items[0]) setCustomerId(custPage.items[0].id);
      }
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await crmApi.invoices.create({
        customerId,
        lineItems: [{ description, quantity: Number(quantity), unitPrice: Number(unitPrice) }],
        taxRatePercent: Number(taxRate) || 0,
        discountAmount: 0,
        dueDate: new Date(`${dueDate}T00:00:00.000Z`).toISOString(),
      });
      setNotice('Invoice created (totals calculated on server).');
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function onPayFull(inv: Invoice) {
    const remaining = Math.round((inv.totalAmount - inv.amountPaid) * 100) / 100;
    if (remaining <= 0) return;
    setError(null);
    try {
      await crmApi.payments.record({
        invoiceId: inv.id,
        amount: remaining,
        method: 'bank_transfer',
        reference: `PAY-${Date.now()}`,
      });
      setNotice(`Recorded payment of $${remaining} for ${inv.invoiceNumber}.`);
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function onCancel(id: string) {
    try {
      await crmApi.invoices.cancel(id);
      setNotice('Invoice cancelled.');
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  return (
    <PageShell title="Invoices" subtitle="Server-computed billing, line items, and payment tracking">
      {canManage && (
        <form onSubmit={onCreate} className="mb-6 grid grid-cols-1 gap-2 sm:grid-cols-6">
          <select className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-2 text-sm" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
            <option value="">Select customer…</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" placeholder="Item description" value={description} onChange={(e) => setDescription(e.target.value)} required />
          <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" type="number" min="1" placeholder="Qty" value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
          <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" type="number" min="0" placeholder="Unit Price" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} required />
          <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
          <button className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500">Create Invoice</button>
        </form>
      )}

      {error && <p role="alert" className="mb-3 text-sm text-red-400">{error}</p>}
      {notice && <p className="mb-3 text-sm text-emerald-400">{notice}</p>}

      {loading && items.length === 0 ? (
        <p className="text-sm text-slate-400">Loading invoices…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-400">No invoices found.</p>
      ) : (
        <ul className="divide-y divide-slate-800">
          {items.map((inv) => (
            <li key={inv.id} className="py-3 flex items-center justify-between text-sm">
              <div>
                <div className="font-medium text-white">{inv.invoiceNumber} — ${inv.totalAmount.toLocaleString()} {inv.currency}</div>
                <div className="text-slate-400">Paid: ${inv.amountPaid.toLocaleString()} • Due {new Date(inv.dueDate).toLocaleDateString()}</div>
              </div>
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs uppercase text-slate-300">{inv.status}</span>
                {canManage && inv.status !== 'paid' && inv.status !== 'cancelled' && (
                  <button type="button" onClick={() => void onPayFull(inv)} className="text-xs text-emerald-400 hover:text-emerald-300">Mark Paid</button>
                )}
                {canCancel && inv.status !== 'paid' && inv.status !== 'cancelled' && (
                  <button type="button" onClick={() => void onCancel(inv.id)} className="text-xs text-red-400 hover:text-red-300">Cancel</button>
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
