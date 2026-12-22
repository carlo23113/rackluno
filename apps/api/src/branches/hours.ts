import { UnprocessableEntityException } from '@nestjs/common'
import type { Prisma } from '@rackluno/database'
import { operatingHours, closingTime, outsideHours } from '@rackluno/shared'
import type { Scope } from '../floor/access'

export async function branchHours(
  tx: Prisma.TransactionClient,
  { businessId, branchId }: Scope,
) {
  const branch = await tx.branch.findUniqueOrThrow({
    where: { businessId_id: { businessId, id: branchId } },
    select: {
      operatingHours: true,
      business: { select: { operatingHours: true } },
    },
  })
  return operatingHours
    .nullable()
    .parse(branch.operatingHours ?? branch.business.operatingHours)
}

// The caller holds the branch and business locks until the write commits.
export async function requireHours(
  tx: Prisma.TransactionClient,
  scope: Scope,
  from: Date,
  to: Date | null,
) {
  const close = closingTime(await branchHours(tx, scope), from.getTime())
  if (close === null || (to && to.getTime() > close))
    throw new UnprocessableEntityException(outsideHours)
}
