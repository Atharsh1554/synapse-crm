import { useEffect, useState } from 'react';
import { PageShell } from '../../components/PageShell';
import { apiErrorMessage } from '../../services/api';
import { crmApi } from '../../services/crm';

export function DashboardPage() {
  const [counts, setCounts] = useState({ customers: 0, leads: 0, invoices: 0, openTasks: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      crmApi.customers.list({ limit: 100 }),
      crmApi.leads.list({ limit: 100 }),
      crmApi.invoices.list({ limit: 100 }),
      crmApi.tasks.list({ limit: 100 }),
    ])
      .then(([customers, leads, invoices, tasks]) => {
        if (!active) return;
        setCounts({
          customers: customers.items.length,
          leads: leads.items.length,
          invoices: invoices.items.length,
          openTasks: tasks.items.filter((t) => t.status !== 'done').length,
        });
      })
      .catch((e) => {
        if (active) setError(apiErrorMessage(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const stats = [
    { label: 'Customers', value: counts.customers },
    { label: 'Leads', value: counts.leads },
    { label: 'Invoices', value: counts.invoices },
    { label: 'Open Tasks', value: counts.openTasks },
  ];

  return (
    <PageShell title="Dashboard" subtitle="Live workspace overview from Firestore CRM collections">
      {error && <p className="mb-4 text-sm text-red-400">{error}</p>}
      {loading ? (
        <p className="text-sm text-slate-400">Loading workspace metrics…</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((stat) => (
            <div key={stat.label} className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
              <div className="text-xs text-slate-400">{stat.label}</div>
              <div className="mt-2 text-2xl font-semibold text-white">{stat.value}</div>
            </div>
          ))}
        </div>
      )}
    </PageShell>
  );
}
