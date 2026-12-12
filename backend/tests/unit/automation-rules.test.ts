import { describe, expect, it } from 'vitest';
import { createAutomationRuleSchema, updateAutomationRuleSchema } from '../../src/schemas/ai.schema.js';

describe('Automation rule schemas', () => {
  it('accepts valid rule with requiresApproval true', () => {
    const parsed = createAutomationRuleSchema.parse({
      name: 'Overdue reminder draft',
      triggerType: 'invoice_overdue',
      actionType: 'draft_payment_reminder',
      enabled: false,
      requiresApproval: true,
    });
    expect(parsed.requiresApproval).toBe(true);
    expect(parsed.enabled).toBe(false);
  });

  it('rejects consequential actions with requiresApproval false', () => {
    expect(() =>
      createAutomationRuleSchema.parse({
        name: 'Unsafe auto-email',
        triggerType: 'invoice_overdue',
        actionType: 'draft_payment_reminder',
        requiresApproval: false,
      }),
    ).toThrow();

    expect(() =>
      updateAutomationRuleSchema.parse({
        actionType: 'propose_meeting',
        requiresApproval: false,
      }),
    ).toThrow();
  });

  it('rejects unknown actions and unexpected spoofed fields', () => {
    expect(() =>
      createAutomationRuleSchema.parse({
        name: 'Bad',
        triggerType: 'manual',
        actionType: 'delete_all_customers',
      }),
    ).toThrow();

    expect(() =>
      createAutomationRuleSchema.parse({
        name: 'Spoof',
        triggerType: 'manual',
        actionType: 'create_task',
        orgId: 'spoofed-org',
      }),
    ).toThrow();
  });
});
