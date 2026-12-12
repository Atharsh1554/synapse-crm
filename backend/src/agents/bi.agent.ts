import type { AgentResult, CrmAgent } from './agent.types.js';
import { crmTools } from '../tools/crm.tools.js';

export const biAgent: CrmAgent = {
  name: 'bi.agent',
  async handle(prompt: string): Promise<AgentResult> {
    const summary = await crmTools.getAnalyticsSummary();
    return {
      agent: 'bi.agent',
      reply: `BI summary for "${prompt}": ${summary.totalCustomers} customers, $${summary.paidRevenue} paid revenue, ${summary.openTasks} open tasks.`,
      data: summary,
    };
  },
};
