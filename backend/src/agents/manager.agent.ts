import type { AgentResult, CrmAgent } from './agent.types.js';
import { emailAgent } from './email.agent.js';
import { invoiceAgent } from './invoice.agent.js';
import { schedulerAgent } from './scheduler.agent.js';
import { biAgent } from './bi.agent.js';

export const managerAgent: CrmAgent = {
  name: 'manager.agent',
  async handle(prompt: string, context?: Record<string, unknown>): Promise<AgentResult> {
    const normalized = prompt.toLowerCase();

    if (normalized.includes('email') || normalized.includes('follow up') || normalized.includes('reply')) {
      return emailAgent.handle(prompt, context);
    }
    if (normalized.includes('invoice') || normalized.includes('bill') || normalized.includes('payment')) {
      return invoiceAgent.handle(prompt, context);
    }
    if (normalized.includes('meeting') || normalized.includes('schedule') || normalized.includes('calendar')) {
      return schedulerAgent.handle(prompt, context);
    }
    if (normalized.includes('revenue') || normalized.includes('analytics') || normalized.includes('report')) {
      return biAgent.handle(prompt, context);
    }

    return {
      agent: 'manager.agent',
      reply: `I can route requests to Email, Invoice, Scheduler, or BI agents. You asked: "${prompt}".`,
    };
  },
};
