import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Sparkles } from 'lucide-react';
import { PageShell } from '../../components/PageShell';
import { useOrg } from '../../organizations/OrgContext';
import { api, apiErrorMessage } from '../../services/api';

interface TrendPoint {
  period: string;
  revenueCollected: number;
  newCustomers: number;
  newLeads: number;
}

interface AnalyticsSummary {
  source: string;
  calculatedBy: string;
  dateRange: { startDate: string; endDate: string };
  actuals: {
    totalCustomers: number;
    newCustomers: number;
    totalLeads: number;
    convertedLeads: number;
    leadConversionRatePercent: number;
    totalInvoiceValue: number;
    paidInvoiceTotal: number;
    pendingInvoiceTotal: number;
    overdueInvoiceCount: number;
    overdueInvoiceTotal: number;
    revenueCollected: number;
    outstandingPayments: number;
    tasksCompleted: number;
    tasksPending: number;
    upcomingMeetings: number;
  };
  estimates: {
    openPipelineValue: number;
  };
  trends: {
    monthly: TrendPoint[];
    weekly: TrendPoint[];
  };
}

interface DailyBriefing {
  id: string;
  date: string;
  summary: string;
  risks: string[];
}

const PIE_COLORS = ['#10b981', '#6366f1', '#ef4444'];

export function AnalyticsPage() {
  const { active } = useOrg();
  const canGenerateBriefing =
    active?.role === 'owner' || active?.role === 'admin' || active?.role === 'manager';

  const [days, setDays] = useState(90);
  const [trendMode, setTrendMode] = useState<'monthly' | 'weekly'>('monthly');
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [briefings, setBriefings] = useState<DailyBriefing[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const endDate = new Date().toISOString();
      const startDate = new Date(Date.now() - days * 86_400_000).toISOString();
      const [sumRes, briefRes] = await Promise.all([
        api.get<{ data: AnalyticsSummary }>('/analytics/summary', { params: { startDate, endDate } }),
        api.get<{ data: { items: DailyBriefing[] } }>('/analytics/briefings', { params: { limit: 5 } }),
      ]);
      setSummary(sumRes.data.data);
      setBriefings(briefRes.data.data.items);
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load, active?.organization.id]);

  async function onGenerateToday() {
    setGenerating(true);
    setError(null);
    try {
      await api.post('/analytics/briefings/today');
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setGenerating(false);
    }
  }

  const trendData = summary ? summary.trends[trendMode] : [];
  const invoiceBreakdown = summary
    ? [
        { name: 'Paid', value: summary.actuals.paidInvoiceTotal },
        { name: 'Pending', value: summary.actuals.pendingInvoiceTotal },
        { name: 'Overdue', value: summary.actuals.overdueInvoiceTotal },
      ].filter((d) => d.value > 0)
    : [];

  return (
    <PageShell
      title="Business Analytics & Briefings"
      subtitle="Verified Firestore metrics (actuals clearly separated from pipeline estimates)"
    >
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <select
            aria-label="Date range"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
            <option value={180}>Last 180 days</option>
            <option value={365}>Last 365 days</option>
          </select>
          <select
            aria-label="Trend granularity"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            value={trendMode}
            onChange={(e) => setTrendMode(e.target.value as 'monthly' | 'weekly')}
          >
            <option value="monthly">Monthly Trends</option>
            <option value="weekly">Weekly Trends</option>
          </select>
        </div>

        {canGenerateBriefing && (
          <button
            type="button"
            disabled={generating}
            onClick={() => void onGenerateToday()}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {generating ? 'Generating…' : "Generate Today's Briefing"}
          </button>
        )}
      </div>

      {error && <p role="alert" className="mb-4 text-sm text-red-500 dark:text-red-400">{error}</p>}

      {loading || !summary ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading analytics…</p>
      ) : (
        <div className="space-y-6">
          {/* KPI Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'Revenue Collected (Actual)', value: `$${summary.actuals.revenueCollected.toLocaleString()}` },
              { label: 'Open Pipeline (Estimate)', value: `$${summary.estimates.openPipelineValue.toLocaleString()}` },
              { label: 'Outstanding Payments', value: `$${summary.actuals.outstandingPayments.toLocaleString()}` },
              { label: 'Overdue Invoices', value: `${summary.actuals.overdueInvoiceCount} ($${summary.actuals.overdueInvoiceTotal.toLocaleString()})` },
              { label: 'Customers (New)', value: `${summary.actuals.totalCustomers} (${summary.actuals.newCustomers})` },
              { label: 'Lead Conversion', value: `${summary.actuals.leadConversionRatePercent}% (${summary.actuals.convertedLeads}/${summary.actuals.totalLeads})` },
              { label: 'Tasks (Done / Open)', value: `${summary.actuals.tasksCompleted} / ${summary.actuals.tasksPending}` },
              { label: 'Upcoming Meetings', value: `${summary.actuals.upcomingMeetings}` },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</div>
                <div className="mt-1.5 text-xl font-semibold text-slate-900 dark:text-white">{kpi.value}</div>
              </div>
            ))}
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Revenue Collected Trend</h2>
              {trendData.length === 0 ? (
                <p className="text-xs text-slate-500 py-12 text-center">No payments recorded in this date range.</p>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trendData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.3} />
                      <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="revenueCollected" name="Revenue ($)" fill="#6366f1" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Customer & Lead Growth</h2>
              {trendData.length === 0 ? (
                <p className="text-xs text-slate-500 py-12 text-center">No customer/lead activity in this date range.</p>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trendData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.3} />
                      <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Line type="monotone" dataKey="newCustomers" name="New Customers" stroke="#10b981" strokeWidth={2} />
                      <Line type="monotone" dataKey="newLeads" name="New Leads" stroke="#f59e0b" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Invoice Breakdown</h2>
              {invoiceBreakdown.length === 0 ? (
                <p className="text-xs text-slate-500 py-12 text-center">No active invoices.</p>
              ) : (
                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={invoiceBreakdown} dataKey="value" nameKey="name" outerRadius={80} label>
                        {invoiceBreakdown.map((_e, idx) => (
                          <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Daily Briefings */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Daily Business Briefings</h2>
              {briefings.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No daily briefings generated yet.
                </p>
              ) : (
                <ul className="space-y-3 text-xs">
                  {briefings.map((b) => (
                    <li key={b.id} className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                      <div className="font-semibold text-slate-900 dark:text-white">{b.date}</div>
                      <p className="mt-1 text-slate-600 dark:text-slate-300">{b.summary}</p>
                      {b.risks.length > 0 && (
                        <ul className="mt-1.5 list-disc pl-4 text-amber-600 dark:text-amber-300">
                          {b.risks.map((r, i) => <li key={i}>{r}</li>)}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </PageShell>
  );
}
