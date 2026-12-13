import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Calendar,
  CheckSquare,
  DollarSign,
  FileText,
  Sparkles,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import { PageShell } from '../../components/PageShell';
import { api, apiErrorMessage } from '../../services/api';
import { crmApi, type Customer, type Invoice, type Lead, type Meeting, type Task } from '../../services/crm';

interface TrendPoint {
  period: string;
  revenueCollected: number;
  newCustomers: number;
  newLeads: number;
}

const STAGE_COLORS: Record<string, string> = {
  new: '#6366f1',
  contacted: '#06b6d4',
  qualified: '#8b5cf6',
  proposal: '#f59e0b',
  won: '#10b981',
  converted: '#10b981',
  lost: '#f43f5e',
};

const INVOICE_COLORS = ['#10b981', '#6366f1', '#f43f5e', '#94a3b8'];

export function DashboardPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [trends, setTrends] = useState<TrendPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      crmApi.customers.list({ limit: 100 }),
      crmApi.leads.list({ limit: 100 }),
      crmApi.invoices.list({ limit: 100 }),
      crmApi.tasks.list({ limit: 100 }),
      crmApi.meetings.list({ limit: 50 }),
      api
        .get<{ trends?: { monthly?: TrendPoint[] } }>('/analytics/summary', {
          params: { range: '90d', granularity: 'monthly' },
        })
        .catch(() => ({ data: { trends: { monthly: [] } } })),
    ])
      .then(([custRes, leadRes, invRes, taskRes, mtgRes, anaRes]) => {
        if (!active) return;
        setCustomers(custRes.items);
        setLeads(leadRes.items);
        setInvoices(invRes.items);
        setTasks(taskRes.items);
        setMeetings(mtgRes.items);
        setTrends(anaRes.data?.trends?.monthly ?? []);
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

  const metrics = useMemo(() => {
    const collected = invoices.reduce((acc, inv) => acc + (inv.amountPaid || 0), 0);
    const totalBilled = invoices.reduce((acc, inv) => acc + (inv.totalAmount || 0), 0);
    const outstanding = Math.max(0, totalBilled - collected);
    const openPipeline = leads
      .filter((l) => l.status !== 'lost' && l.status !== 'won')
      .reduce((acc, l) => acc + (l.estimatedValue || 0), 0);
    const openTasks = tasks.filter((t) => t.status !== 'done').length;
    const doneTasks = tasks.filter((t) => t.status === 'done').length;
    const upcomingMeetings = meetings.filter((m) => m.status === 'scheduled').length;
    return { collected, totalBilled, outstanding, openPipeline, openTasks, doneTasks, upcomingMeetings };
  }, [invoices, leads, tasks, meetings]);

  const pipelineData = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of leads) {
      const key = (l.status || 'new').toLowerCase();
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    const order = ['new', 'contacted', 'qualified', 'proposal', 'converted', 'lost'];
    const entries = order
      .filter((k) => map.has(k))
      .map((k) => ({ stage: k.charAt(0).toUpperCase() + k.slice(1), count: map.get(k) ?? 0, key: k }));
    for (const [k, v] of map.entries()) {
      if (!order.includes(k)) entries.push({ stage: k, count: v, key: k });
    }
    return entries.length > 0 ? entries : [{ stage: 'No leads yet', count: 0, key: 'new' }];
  }, [leads]);

  const invoiceBreakdown = useMemo(() => {
    const paid = invoices.filter((i) => i.status === 'paid').length;
    const overdue = invoices.filter((i) => i.status === 'overdue').length;
    const pending = invoices.filter((i) => i.status === 'sent' || i.status === 'draft' || i.status === 'pending_approval').length;
    const cancelled = invoices.filter((i) => i.status === 'cancelled').length;
    const raw = [
      { name: 'Paid', value: paid },
      { name: 'Pending', value: pending },
      { name: 'Overdue', value: overdue },
      { name: 'Cancelled', value: cancelled },
    ].filter((d) => d.value > 0);
    return raw.length > 0 ? raw : [{ name: 'No Invoices', value: 1 }];
  }, [invoices]);

  const chartTrends = useMemo(() => {
    if (trends.length > 0) return trends;
    return [
      {
        period: new Date().toISOString().slice(0, 7),
        revenueCollected: metrics.collected,
        newCustomers: customers.length,
        newLeads: leads.length,
      },
    ];
  }, [trends, metrics.collected, customers.length, leads.length]);

  const taskTotal = metrics.openTasks + metrics.doneTasks;
  const taskCompletionPct = taskTotal > 0 ? Math.round((metrics.doneTasks / taskTotal) * 100) : 0;

  const kpis = [
    {
      label: 'Customers',
      value: customers.length,
      sub: `${customers.filter((c) => c.status === 'active').length} active accounts`,
      icon: Users,
      accent: 'from-violet-500/20 to-indigo-500/10 text-violet-500 border-violet-500/20',
    },
    {
      label: 'Leads & Pipeline',
      value: leads.length,
      sub: `$${metrics.openPipeline.toLocaleString()} open pipeline`,
      icon: Target,
      accent: 'from-cyan-500/20 to-sky-500/10 text-cyan-500 border-cyan-500/20',
    },
    {
      label: 'Revenue Collected',
      value: `$${metrics.collected.toLocaleString()}`,
      sub: `${invoices.length} invoices • $${metrics.outstanding.toLocaleString()} due`,
      icon: DollarSign,
      accent: 'from-emerald-500/20 to-teal-500/10 text-emerald-500 border-emerald-500/20',
    },
    {
      label: 'Open Tasks',
      value: metrics.openTasks,
      sub: `${metrics.upcomingMeetings} upcoming meetings`,
      icon: CheckSquare,
      accent: 'from-amber-500/20 to-orange-500/10 text-amber-500 border-amber-500/20',
    },
  ];

  return (
    <PageShell
      title="Dashboard"
      subtitle="Live workspace overview from Firestore CRM collections"
      actions={
        <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
          <TrendingUp className="h-3.5 w-3.5" />
          Real-time Firestore Sync
        </div>
      }
    >
      {error && <p role="alert" className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-500">{error}</p>}

      {loading ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading workspace metrics…</p>
      ) : (
        <div className="space-y-6">
          {/* KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {kpis.map((stat) => {
              const Icon = stat.icon;
              return (
                <div
                  key={stat.label}
                  className="group rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 transition-all hover:border-violet-500/40 hover:shadow-md dark:border-slate-800/80 dark:bg-slate-950/60"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {stat.label}
                    </span>
                    <div className={`flex h-8 w-8 items-center justify-center rounded-xl border bg-gradient-to-br ${stat.accent}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                  </div>
                  <div className="mt-3 text-2xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums">
                    {stat.value}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{stat.sub}</div>
                </div>
              );
            })}
          </div>

          {/* Primary Charts Row */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Revenue & Growth Area Chart */}
            <div className="lg:col-span-7 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-5 dark:border-slate-800/80 dark:bg-slate-950/50">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Revenue & Growth Trajectory</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Collected revenue across active periods</p>
                </div>
                <span className="rounded-lg bg-violet-500/10 px-2.5 py-1 text-[11px] font-semibold text-violet-600 dark:text-violet-300">
                  Actuals
                </span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartTrends} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.45} />
                        <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#1e293b',
                        borderRadius: '12px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="revenueCollected"
                      name="Revenue ($)"
                      stroke="#8b5cf6"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#revGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Lead Pipeline Bar Chart */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-5 dark:border-slate-800/80 dark:bg-slate-950/50">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Sales Pipeline Stages</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Distribution of leads by stage</p>
                </div>
                <Sparkles className="h-4 w-4 text-cyan-500" />
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={pipelineData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" vertical={false} />
                    <XAxis dataKey="stage" tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#1e293b',
                        borderRadius: '12px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="count" name="Leads" radius={[8, 8, 0, 0]}>
                      {pipelineData.map((entry) => (
                        <Cell key={entry.stage} fill={STAGE_COLORS[entry.key] ?? '#6366f1'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Secondary Row: Invoice Donut + Task Pulse & Upcoming Meetings */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-5 dark:border-slate-800/80 dark:bg-slate-950/50">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Invoice Breakdown</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Status across {invoices.length} invoices</p>
                </div>
                <FileText className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={invoiceBreakdown}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={74}
                      paddingAngle={4}
                    >
                      {invoiceBreakdown.map((entry, idx) => (
                        <Cell key={entry.name} fill={INVOICE_COLORS[idx % INVOICE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#1e293b',
                        borderRadius: '12px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 flex flex-wrap justify-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                {invoiceBreakdown.map((item, idx) => (
                  <span key={item.name} className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: INVOICE_COLORS[idx % INVOICE_COLORS.length] }} />
                    {item.name}: <strong className="text-slate-800 dark:text-slate-200">{item.value}</strong>
                  </span>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-5 dark:border-slate-800/80 dark:bg-slate-950/50 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Task Execution Pulse</h2>
                  <span className="text-xs font-semibold text-violet-600 dark:text-violet-400 tabular-nums">
                    {taskCompletionPct}% complete ({metrics.doneTasks}/{taskTotal})
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-violet-600 to-cyan-500 transition-all duration-500"
                    style={{ width: `${taskCompletionPct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Upcoming Meetings</h3>
                  <Calendar className="h-4 w-4 text-indigo-500" />
                </div>
                {meetings.filter((m) => m.status === 'scheduled').length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">No upcoming meetings scheduled.</p>
                ) : (
                  <ul className="space-y-2">
                    {meetings
                      .filter((m) => m.status === 'scheduled')
                      .slice(0, 3)
                      .map((m) => (
                        <li
                          key={m.id}
                          className="flex items-center justify-between rounded-xl border border-slate-200/70 bg-white/80 px-3 py-2 text-xs dark:border-slate-800/80 dark:bg-slate-900/70"
                        >
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate">{m.title}</span>
                          <span className="text-slate-500 dark:text-slate-400 shrink-0 ml-2">
                            {new Date(m.startTime).toLocaleDateString()}
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}
