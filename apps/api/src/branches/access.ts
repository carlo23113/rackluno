import type { Role } from '@rackluno/database'
export function branchScope(businessId: string, userId: string, role: Role) {
  return role === 'OWNER' || role === 'CUSTOMER'
    ? { businessId }
    : { businessId, assignments: { some: { userId, businessId } } }
}
