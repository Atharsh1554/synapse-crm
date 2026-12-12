import { describe, expect, it } from 'vitest';
import { assignableRoles, canAssign, canManageMember, hasAtLeast } from '../../src/organizations/roles.js';

describe('roles', () => {
  it('orders roles', () => {
    expect(hasAtLeast('owner', 'admin')).toBe(true);
    expect(hasAtLeast('manager', 'admin')).toBe(false);
    expect(hasAtLeast('employee', 'employee')).toBe(true);
  });
  it('owner role is never assignable', () => {
    expect(assignableRoles('owner')).toEqual(['admin', 'manager', 'employee']);
    expect(canAssign('owner', 'owner')).toBe(false);
  });
  it('admin cannot grant admin', () => {
    expect(canAssign('admin', 'admin')).toBe(false);
    expect(canAssign('admin', 'manager')).toBe(true);
  });
  it('employees and managers can assign nothing meaningful beyond lower roles', () => {
    expect(assignableRoles('employee')).toEqual([]);
    expect(assignableRoles('manager')).toEqual(['employee']);
  });
  it('can only manage strictly lower roles', () => {
    expect(canManageMember('admin', 'admin')).toBe(false);
    expect(canManageMember('admin', 'owner')).toBe(false);
    expect(canManageMember('owner', 'admin')).toBe(true);
  });
});
