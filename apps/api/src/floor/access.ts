import { effectivePermissions } from '@rackluno/shared'
import { ForbiddenException } from '@nestjs/common'
import type { Prisma } from '@rackluno/database'
import { branchScope } from '../branches/access'

export interface Scope {
  businessId: string
  branchId: string
}
export async function authorize(
  db: Prisma.TransactionClient,
  userId: string,
  { businessId, branchId }: Scope,
  mode: 'snapshot' | 'lock' = 'lock',
) {
  // Repeatable-read queries already see one consistent membership snapshot.
  // Locking a concurrently changed row there can raise PostgreSQL 40001.
  if (mode === 'lock')
    await db.$queryRaw`SELECT "userId" FROM "Membership" WHERE "businessId"=${businessId} AND "userId"=${userId} FOR SHARE`
  const member = await db.membership.findUnique({
    where: { active: true, businessId_userId: { businessId, userId } },
  })
  if (
    !member ||
    member.role === 'CUSTOMER' ||
    !(await db.branch.findFirst({
      where: { id: branchId, ...branchScope(businessId, userId, member.role) },
    }))
  )
    throw new ForbiddenException()
  return effectivePermissions(member)
}
