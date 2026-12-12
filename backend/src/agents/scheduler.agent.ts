import type { AgentResult, CrmAgent } from './agent.types.js';

export const schedulerAgent: CrmAgent = {
  name: 'scheduler.agent',
  async handle(prompt: string): Promise<AgentResult> {
    return {
      agent: 'scheduler.agent',
      reply: `Scheduler agent processed request: "${prompt}". Proposed slots: tomorrow 10:00 AM or 2:00 PM.`,
      data: {
        proposedSlots: ['10:00 AM', '2:00 PM'],
      },
    };
  },
};
