import { z } from 'zod';
import type { TenantContext } from '../../auth/tenant.guard.js';
import { ForbiddenError, HttpError } from '../../common/errors.js';
import { parse } from '../../common/validate.js';
import type { CrmService } from '../../crm/crm.service.js';
import { hasAtLeast, type Role } from '../../organizations/roles.js';
import type { AgentLogRepository, EmailRepository } from '../../repositories/crm.repositories.js';
import { docIdSchema } from '../../schemas/common.schema.js';
import { CUSTOMER_STATUSES, INVOICE_STATUSES, LEAD_STATUSES, MEETING_STATUSES, TASK_STATUSES } from '../../schemas/crm.schema.js';

export class ToolExecutionError extends HttpError {
  constructor(message: string) {
    super(502, message, 'tool_execution_error');
  }
}

export interface RegisteredTool<TIn = unknown, TOut = unknown> {
  name: string;
  description: string;
  minRole: Role;
  inputSchema: z.ZodType<TIn>;
  outputSchema: z.ZodType<TOut>;
  timeoutMs?: number;
  handler: (ctx: TenantContext, input: TIn) => Promise<TOut>;
}

async function withTimeout<T>(ms: number, fn: () => Promise<T>, toolName: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new ToolExecutionError(`Tool "${toolName}" timed out after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class CrmToolRegistry {
  private readonly tools = new Map<string, RegisteredTool<unknown, unknown>>();

  register<TIn, TOut>(tool: RegisteredTool<TIn, TOut>): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Duplicate tool registration: ${tool.name}`);
    }
    this.tools.set(tool.name, tool as RegisteredTool<unknown, unknown>);
  }

  listTools(): { name: string; description: string; minRole: Role }[] {
    return [...this.tools.values()].map((t) => ({
      name: t.name,
      description: t.description,
      minRole: t.minRole,
    }));
  }

  async execute(
    ctx: TenantContext,
    toolName: string,
    rawInput: unknown,
    meta?: { runId?: string; agentName?: string; agentLogs?: AgentLogRepository },
  ): Promise<unknown> {
    const tool = this.tools.get(toolName);
    if (!tool) {
      throw new ToolExecutionError(`Unknown or unauthorized tool: ${toolName}`);
    }
    if (!hasAtLeast(ctx.role, tool.minRole)) {
      throw new ForbiddenError(`Role "${ctx.role}" cannot execute tool "${toolName}" (requires "${tool.minRole}")`);
    }

    const parsedInput = parse(tool.inputSchema, rawInput);
    const timeoutMs = tool.timeoutMs ?? 10_000;

    try {
      const result = await withTimeout(timeoutMs, () => tool.handler(ctx, parsedInput), tool.name);
      const validatedOutput = tool.outputSchema.parse(result);

      if (meta?.runId && meta.agentLogs) {
        await meta.agentLogs
          .createAction(ctx.orgId, ctx.actorUid, {
            runId: meta.runId,
            agentName: meta.agentName ?? 'manager.agent',
            toolName: tool.name,
            inputSummary: (parsedInput as Record<string, unknown>) ?? {},
            outputSummary: { ok: true },
            status: 'executed',
          })
          .catch(() => {});
      }

      return validatedOutput;
    } catch (err) {
      if (meta?.runId && meta.agentLogs) {
        await meta.agentLogs
          .createAction(ctx.orgId, ctx.actorUid, {
            runId: meta.runId,
            agentName: meta.agentName ?? 'manager.agent',
            toolName: tool.name,
            inputSummary: (parsedInput as Record<string, unknown>) ?? {},
            outputSummary: { error: err instanceof Error ? err.message : 'failed' },
            status: 'failed',
          })
          .catch(() => {});
      }
      throw err;
    }
  }
}

const listLimitSchema = z.object({ limit: z.number().int().min(1).max(50).default(20) }).strict();
const listOutputSchema = z.object({ items: z.array(z.record(z.string(), z.unknown())) });

export function createDefaultToolRegistry(deps: {
  crmService: CrmService;
  emails: EmailRepository;
}): CrmToolRegistry {
  const registry = new CrmToolRegistry();

  registry.register({
    name: 'list_customers',
    description: 'List authorized customers in the active organization.',
    minRole: 'employee',
    inputSchema: listLimitSchema.extend({ status: z.enum(CUSTOMER_STATUSES).optional() }).strict(),
    outputSchema: listOutputSchema,
    handler: async (ctx, input) => ({
      items: (await deps.crmService.listCustomers(ctx, input)).items as unknown as Record<string, unknown>[],
    }),
  });

  registry.register({
    name: 'list_leads',
    description: 'List authorized leads in the active organization.',
    minRole: 'employee',
    inputSchema: listLimitSchema.extend({ status: z.enum(LEAD_STATUSES).optional() }).strict(),
    outputSchema: listOutputSchema,
    handler: async (ctx, input) => ({
      items: (await deps.crmService.listLeads(ctx, input)).items as unknown as Record<string, unknown>[],
    }),
  });

  registry.register({
    name: 'list_emails',
    description: 'List authorized email records stored in the organization CRM.',
    minRole: 'employee',
    inputSchema: listLimitSchema,
    outputSchema: listOutputSchema,
    handler: async (ctx, input) => ({
      items: (await deps.emails.list(ctx.orgId, input)).items as unknown as Record<string, unknown>[],
    }),
  });

  registry.register({
    name: 'list_invoices',
    description: 'List authorized invoices in the active organization.',
    minRole: 'employee',
    inputSchema: listLimitSchema.extend({ status: z.enum(INVOICE_STATUSES).optional() }).strict(),
    outputSchema: listOutputSchema,
    handler: async (ctx, input) => ({
      items: (await deps.crmService.listInvoices(ctx, input)).items as unknown as Record<string, unknown>[],
    }),
  });

  registry.register({
    name: 'list_payments',
    description: 'List authorized payment records in the active organization.',
    minRole: 'employee',
    inputSchema: listLimitSchema.extend({ invoiceId: docIdSchema.optional() }).strict(),
    outputSchema: listOutputSchema,
    handler: async (ctx, input) => ({
      items: (
        await deps.crmService.listPayments(ctx, { invoiceId: input.invoiceId }, { limit: input.limit })
      ).items as unknown as Record<string, unknown>[],
    }),
  });

  registry.register({
    name: 'list_meetings',
    description: 'List authorized meetings in the active organization.',
    minRole: 'employee',
    inputSchema: listLimitSchema.extend({ status: z.enum(MEETING_STATUSES).optional() }).strict(),
    outputSchema: listOutputSchema,
    handler: async (ctx, input) => ({
      items: (await deps.crmService.listMeetings(ctx, input)).items as unknown as Record<string, unknown>[],
    }),
  });

  registry.register({
    name: 'list_tasks',
    description: 'List authorized tasks in the active organization.',
    minRole: 'employee',
    inputSchema: listLimitSchema.extend({ status: z.enum(TASK_STATUSES).optional() }).strict(),
    outputSchema: listOutputSchema,
    handler: async (ctx, input) => ({
      items: (await deps.crmService.listTasks(ctx, input)).items as unknown as Record<string, unknown>[],
    }),
  });

  return registry;
}
