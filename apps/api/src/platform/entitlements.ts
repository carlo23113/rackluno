import {
  ConflictException,
  ForbiddenException,
  HttpException,
} from '@nestjs/common'
import type { Prisma } from '@rackluno/database'
import { entitlements, feature, type Feature } from '@rackluno/shared'

type Tx = Prisma.TransactionClient
export function limits(
  plan: {
    features: string[]
    branchLimit: number | null
    tableLimit: number | null
  } | null,
) {
  return entitlements.parse(
    plan ?? { features: feature.options, branchLimit: null, tableLimit: null },
  )
}

export async function rights(tx: Tx, businessId: string) {
  const row = await tx.business.findUniqueOrThrow({
    where: { id: businessId },
    select: { catalogPlan: true },
  })
  return limits(row.catalogPlan)
}
export async function requireFeature(tx: Tx, businessId: string, key: Feature) {
  if (!(await rights(tx, businessId)).features.includes(key))
    throw new ForbiddenException()
}

export async function tableLimitReached(
  tx: Tx,
  businessId: string,
  limit: number | null,
) {
  if (limit === null) return false
  return (
    (await tx.floorTable.count({ where: { businessId, archived: false } })) >=
    limit
  )
}

// Serialize creation across branches and with subscription changes.
export async function requireCapacity(
  tx: Tx,
  businessId: string,
  resource: 'branch' | 'table',
) {
  await tx.$queryRaw`SELECT id FROM "Business" WHERE id=${businessId} FOR UPDATE`
  const plan = await rights(tx, businessId)
  const limit = resource === 'branch' ? plan.branchLimit : plan.tableLimit
  if (limit === null) return
  const full =
    resource === 'branch'
      ? (await tx.branch.count({ where: { businessId } })) >= limit
      : await tableLimitReached(tx, businessId, limit)
  if (full) throw new HttpException('Subscription limit reached', 422)
}

// Never strand active work when a feature is removed.
export async function checkTransition(
  tx: Tx,
  businessIds: string[],
  features: string[],
) {
  if (!businessIds.length) return
  const businessId = { in: businessIds }
  if (
    !features.includes('POS') &&
    (await tx.shift.findFirst({ where: { businessId, closedAt: null } }))
  )
    throw new ConflictException('Close shifts first')
  if (
    (!features.includes('POS') || !features.includes('TIMERS')) &&
    (await tx.playSession.findFirst({ where: { businessId, settledAt: null } }))
  )
    throw new ConflictException('Settle sessions first')
  if (
    !features.includes('RESERVATIONS') &&
    (await tx.reservation.findFirst({
      where: {
        businessId,
        cancelledAt: null,
        sessionId: null,
        endsAt: { gt: new Date() },
      },
    }))
  )
    throw new ConflictException('Resolve reservations first')
}
