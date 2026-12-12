import { z } from 'zod';
import { docIdSchema } from '../../schemas/common.schema.js';

export const TARGET_AGENTS = [
  'manager.agent',
  'email.agent',
  'invoice.agent',
  'scheduler.agent',
  'bi.agent',
] as const;

export const ManagerPlanSchema = z.object({
  intent: z.enum([
    'general_chat',
    'crm_summarization',
    'email_summarization',
    'invoice_analysis',
    'business_intelligence',
    'complex_planning',
  ]),
  targetAgent: z.enum(TARGET_AGENTS),
  requiresDataRetrieval: z.boolean(),
  requiresApprovalForExecution: z.boolean(),
  planSteps: z.array(z.string().min(1).max(300)).max(8),
  reply: z.string().min(1).max(12_000),
});

export type ManagerPlan = z.infer<typeof ManagerPlanSchema>;

export const aiChatRequestSchema = z
  .object({
    prompt: z.string().trim().min(1).max(4000),
    conversationId: docIdSchema.optional(),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .strict();

export const aiMessageRequestSchema = z
  .object({
    prompt: z.string().trim().min(1).max(4000),
    idempotencyKey: z.string().trim().min(8).max(128).optional(),
  })
  .strict();

export function redactSensitiveText(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/(sk-[A-Za-z0-9_-]{10,}|AIza[A-Za-z0-9_-]{10,})/g, '[REDACTED_KEY]');
}
