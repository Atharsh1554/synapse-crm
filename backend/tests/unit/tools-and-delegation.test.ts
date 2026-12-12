import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { selectAgentsForRequest } from '../../src/ai/orchestration/graph.js';
import { CrmToolRegistry, ToolExecutionError } from '../../src/ai/tools/tool-registry.js';
import type { TenantContext } from '../../src/auth/tenant.guard.js';
import { ForbiddenError, ValidationError } from '../../src/common/errors.js';

const empCtx: TenantContext = { orgId: 'org1', actorUid: 'u1', role: 'employee' };
const mgrCtx: TenantContext = { orgId: 'org1', actorUid: 'u2', role: 'manager' };

describe('CrmToolRegistry', () => {
  it('enforces RBAC, strict input validation, and timeouts', async () => {
    const reg = new CrmToolRegistry();
    reg.register({
      name: 'manager_only_tool',
      description: 'Requires manager',
      minRole: 'manager',
      inputSchema: z.object({ limit: z.number().int().positive() }).strict(),
      outputSchema: z.object({ ok: z.boolean() }),
      timeoutMs: 25,
      handler: async (_ctx, input) => {
        if (input.limit === 999) {
          await new Promise((r) => setTimeout(r, 80));
        }
        return { ok: true };
      },
    });

    // Unknown tool
    await expect(reg.execute(mgrCtx, 'nonexistent', {})).rejects.toBeInstanceOf(ToolExecutionError);

    // Role escalation blocked
    await expect(reg.execute(empCtx, 'manager_only_tool', { limit: 5 })).rejects.toBeInstanceOf(ForbiddenError);

    // Invalid / spoofed extra fields blocked
    await expect(
      reg.execute(mgrCtx, 'manager_only_tool', { limit: 5, orgId: 'spoofed' }),
    ).rejects.toBeInstanceOf(ValidationError);

    // Timeout enforced
    await expect(reg.execute(mgrCtx, 'manager_only_tool', { limit: 999 })).rejects.toBeInstanceOf(ToolExecutionError);

    // Valid execution
    await expect(reg.execute(mgrCtx, 'manager_only_tool', { limit: 5 })).resolves.toEqual({ ok: true });
  });
});

describe('Manager delegation selection', () => {
  it('routes single and multi-agent requests while capping max agents', () => {
    expect(selectAgentsForRequest('Show overdue invoices', 'invoice.agent')).toEqual(['invoice.agent']);
    expect(selectAgentsForRequest('Check overdue invoices and draft reminder emails', 'invoice.agent')).toEqual([
      'invoice.agent',
      'email.agent',
    ]);
    // Cap at 2 even if prompt mentions all 4 domains
    expect(
      selectAgentsForRequest('Check emails, invoices, schedule meeting, and revenue report', 'manager.agent', 2),
    ).toHaveLength(2);
  });
});
