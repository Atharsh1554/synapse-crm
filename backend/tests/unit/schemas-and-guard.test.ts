import { describe, expect, it } from 'vitest';
import { authorizeTenant } from '../../src/auth/tenant.guard.js';
import { ForbiddenError, ValidationError } from '../../src/common/errors.js';
import {
  createApprovalSchema,
  createCustomerSchema,
  createInvoiceSchema,
  createMeetingSchema,
  orgIdSchema,
} from '../../src/schemas/index.js';
import { InMemoryOrgRepo } from '../support/fakes.js';

describe('Zod schemas', () => {
  it('accepts valid customer and strips/normalizes email', () => {
    const parsed = createCustomerSchema.parse({
      name: 'Ada Lovelace',
      email: 'ADA@EXAMPLE.COM',
      status: 'vip',
    });
    expect(parsed.email).toBe('ada@example.com');
    expect(parsed.tags).toEqual([]);
  });

  it('rejects unexpected extra fields on strict schemas', () => {
    expect(() =>
      createCustomerSchema.parse({
        name: 'Ada',
        email: 'ada@example.com',
        orgId: 'spoofed-org',
      }),
    ).toThrow();
  });

  it('validates invoice line items and rejects negative amounts', () => {
    expect(() =>
      createInvoiceSchema.parse({
        customerId: 'cust_1',
        lineItems: [{ description: 'Work', quantity: 1, unitPrice: -10 }],
        dueDate: '2026-12-31T00:00:00.000Z',
      }),
    ).toThrow();
  });

  it('rejects meeting where endTime <= startTime', () => {
    expect(() =>
      createMeetingSchema.parse({
        title: 'Sync',
        startTime: '2026-12-20T10:00:00.000Z',
        endTime: '2026-12-20T09:00:00.000Z',
      }),
    ).toThrow();
  });

  it('validates approval idempotencyKey length and malformed orgId', () => {
    expect(() =>
      createApprovalSchema.parse({
        agentName: 'email.agent',
        actionType: 'send_email',
        idempotencyKey: 'short',
        payload: {},
        reason: 'Test',
        expiresAt: '2026-12-31T00:00:00.000Z',
      }),
    ).toThrow();
    expect(() => orgIdSchema.parse('bad/org/id')).toThrow();
  });
});

describe('authorizeTenant guard', () => {
  it('enforces membership, role hierarchy, and valid orgId', async () => {
    const repo = new InMemoryOrgRepo();
    const { organization } = await repo.createOrganization({
      name: 'Acme',
      owner: { uid: 'alice', email: 'alice@a.com', displayName: 'Alice' },
    });
    await repo.addMember(
      organization.id,
      { uid: 'erin', email: 'erin@a.com', displayName: 'Erin', role: 'employee' },
      { actorUid: 'alice', action: 'member.add' },
    );

    await expect(authorizeTenant(repo, 'bad/id', 'alice', 'employee')).rejects.toBeInstanceOf(ValidationError);
    await expect(authorizeTenant(repo, organization.id, 'stranger', 'employee')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(authorizeTenant(repo, organization.id, 'erin', 'manager')).rejects.toBeInstanceOf(ForbiddenError);

    const ctx = await authorizeTenant(repo, organization.id, 'erin', 'employee');
    expect(ctx).toEqual({ orgId: organization.id, actorUid: 'erin', role: 'employee' });
  });
});
