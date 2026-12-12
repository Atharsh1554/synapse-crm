import type { TenantContext } from '../../auth/tenant.guard.js';
import type {
  SpecializedAgent,
  SpecializedAgentDeps,
  SpecializedAgentOutput,
} from './specialized.types.js';

export class BiSpecializedAgent implements SpecializedAgent {
  readonly name = 'bi.agent' as const;

  constructor(private readonly deps: SpecializedAgentDeps) {}

  async run(ctx: TenantContext, _prompt: string, runId: string): Promise<SpecializedAgentOutput> {
    const [custRes, leadRes, invRes, payRes, taskRes] = (await Promise.all([
      this.deps.tools.execute(ctx, 'list_customers', { limit: 50 }, { runId, agentName: this.name, agentLogs: this.deps.agentLogs }),
      this.deps.tools.execute(ctx, 'list_leads', { limit: 50 }, { runId, agentName: this.name, agentLogs: this.deps.agentLogs }),
      this.deps.tools.execute(ctx, 'list_invoices', { limit: 50 }, { runId, agentName: this.name, agentLogs: this.deps.agentLogs }),
      this.deps.tools.execute(ctx, 'list_payments', { limit: 50 }, { runId, agentName: this.name, agentLogs: this.deps.agentLogs }),
      this.deps.tools.execute(ctx, 'list_tasks', { limit: 50 }, { runId, agentName: this.name, agentLogs: this.deps.agentLogs }),
    ])) as [
      { items: { status: string }[] },
      { items: { status: string; estimatedValue?: number }[] },
      { items: { status: string; totalAmount: number; amountPaid: number }[] },
      { items: { amount: number }[] },
      { items: { status: string; dueDate?: string | null }[] },
    ];

    const nowMs = Date.now();
    const totalCustomers = custRes.items.length;
    const totalLeads = leadRes.items.length;
    const estimatedPipelineValue = Math.round(
      leadRes.items
        .filter((l) => l.status !== 'lost' && l.status !== 'won')
        .reduce((s, l) => s + (l.estimatedValue ?? 0), 0) * 100,
    ) / 100;

    const actualCollectedRevenue = Math.round(payRes.items.reduce((s, p) => s + (p.amount ?? 0), 0) * 100) / 100;
    const overdueInvoices = invRes.items.filter((i) => i.status === 'overdue').length;
    const openTasks = taskRes.items.filter((t) => t.status !== 'done').length;
    const overdueTasks = taskRes.items.filter(
      (t) => t.status !== 'done' && t.dueDate && new Date(t.dueDate).getTime() < nowMs,
    ).length;

    const summary =
      `Actual Firestore metrics: ${totalCustomers} customer(s), ${totalLeads} lead(s), ` +
      `$${actualCollectedRevenue.toLocaleString()} collected revenue, ${overdueInvoices} overdue invoice(s), ` +
      `${openTasks} open task(s) (${overdueTasks} overdue). ` +
      `Estimated open lead pipeline: $${estimatedPipelineValue.toLocaleString()}.`;

    return {
      agent: this.name,
      summary,
      retrievedSummary: {
        source: 'firestore',
        calculatedBy: 'backend',
        generatedAt: new Date(nowMs).toISOString(),
        timeRange: { window: 'latest_50_records_per_collection' },
        actuals: {
          totalCustomers,
          totalLeads,
          actualCollectedRevenue,
          overdueInvoices,
          openTasks,
          overdueTasks,
        },
        estimates: {
          openLeadPipelineValue: estimatedPipelineValue,
        },
      },
      proposedApprovals: [],
      toolCallsUsed: 5,
    };
  }
}
