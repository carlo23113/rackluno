import { ForbiddenException, HttpException } from '@nestjs/common'
import type { Prisma } from '@rackluno/database'
import { evaluateAccess } from './policy'

export const openInvoices = {
  where: { status: 'OPEN' },
  select: { status: true, due: true, requestedPlanId: true },
} satisfies Prisma.SubscriptionInvoiceFindManyArgs

export async function billingAllowed(
  db: Prisma.TransactionClient,
  userId: string,
  businessId: string,
) {
  const member = await db.membership.findUnique({
    where: { active: true, businessId_userId: { businessId, userId } },
    select: {
      user: { select: { platformOwner: true } },
      business: {
        select: {
          subscriptionStatus: true,
          planId: true,
          graceDays: true,
          nextBill: true,
          invoices: openInvoices,
        },
      },
    },
  })
  if (!member) throw new ForbiddenException()
  return (
    member.user.platformOwner ||
    evaluateAccess(member.business, new Date()).allowed
  )
}
export function subscriptionRequired(): never {
  throw new HttpException('Subscription required', 402)
}
