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
) {
  const member = await db.membership.findUnique({
    where: { businessId_userId: { businessId, userId } },
  })
  if (
    !member ||
    member.role === 'CUSTOMER' ||
    !(await db.branch.findFirst({
      where: { id: branchId, ...branchScope(businessId, userId, member.role) },
    }))
  )
    throw new ForbiddenException()
  return member.role
}
