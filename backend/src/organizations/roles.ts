export const ROLES = ['owner', 'admin', 'manager', 'employee'] as const;
export type Role = (typeof ROLES)[number];

const RANK: Record<Role, number> = { owner: 4, admin: 3, manager: 2, employee: 1 };

export function roleRank(role: Role): number {
  return RANK[role];
}

export function hasAtLeast(actual: Role, required: Role): boolean {
  return RANK[actual] >= RANK[required];
}

/** Roles an actor may grant: strictly below their own. The owner role is never grantable. */
export function assignableRoles(actor: Role): Role[] {
  return ROLES.filter((r) => r !== 'owner' && RANK[r] < RANK[actor]);
}

export function canAssign(actor: Role, target: Role): boolean {
  return assignableRoles(actor).includes(target);
}

/** Actor may modify/remove another member only if strictly outranking them. */
export function canManageMember(actor: Role, memberRole: Role): boolean {
  return RANK[actor] > RANK[memberRole];
}
