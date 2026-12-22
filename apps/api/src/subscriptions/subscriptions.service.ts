import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common'
import {
  normalizeScreenshot,
  submitProof,
  invoiceHistory,
  summarizeInvoice,
  type Screenshot,
} from './proofs'
import { Prisma } from '@rackluno/database'
import {
  effectivePermissions,
  ownerBilling,
  closeout,
  yearlyTotal,
  type RenewalRequest,
  type ProofFields,
} from '@rackluno/shared'
import { expiredAt, quote } from '@rackluno/billing'
import { Database } from '../db'
import { localDate } from '../reports/period'
import { branchScope } from '../branches/access'
import { playDetails, currentShift } from '../pos/register'
import { evaluateAccess } from './policy'
import { billingAllowed } from './access'

type Tx = Prisma.TransactionClient
async function owner(tx: Tx, userId: string, businessId: string) {
  const membership = await tx.membership.findUnique({
    where: { active: true, businessId_userId: { businessId, userId } },
  })
  if (membership?.role !== 'OWNER') throw new ForbiddenException()
}

@Injectable()
export class SubscriptionsService {
  constructor(@Inject(Database) private db: Database) {}
  async read(userId: string, businessId: string) {
    await owner(this.db, userId, businessId)
    const business = await this.db.business.findUniqueOrThrow({
      where: { id: businessId },
      include: { invoices: invoiceHistory },
    })
    const subscriptions = await this.db.plan.findMany({
      orderBy: { monthlyPrice: 'asc' },
    })
    return ownerBilling.parse({
      ...business,
      subscriptions,
      access: evaluateAccess(business, new Date()),
      invoices: business.invoices.map(summarizeInvoice),
    })
  }
  async upload(
    userId: string,
    businessId: string,
    invoiceId: string,
    fields: ProofFields,
    file?: Screenshot,
  ) {
    await owner(this.db, userId, businessId)
    const screenshot = await normalizeScreenshot(file)
    try {
      await this.db.$transaction((tx) =>
        submitProof(tx, businessId, invoiceId, userId, fields, screenshot),
      )
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new ConflictException()
      throw e
    }
  }
  async request(userId: string, businessId: string, input: RenewalRequest) {
    await this.db.$transaction(async (tx) => {
      await owner(tx, userId, businessId)
      await tx.$queryRaw`SELECT id FROM "Plan" WHERE id=${input.planId} FOR SHARE`
      const plan = await tx.plan.findUnique({ where: { id: input.planId } })
      if (!plan || plan.version !== input.planVersion)
        throw new ConflictException()
      const result = await tx.business.updateMany({
        where: {
          id: businessId,
          subscriptionVersion: input.subscriptionVersion,
        },
        data: { subscriptionVersion: { increment: 1 } },
      })
      if (!result.count) throw new ConflictException()
      const b = await tx.business.findUniqueOrThrow({
        where: { id: businessId },
        include: { invoices: true },
      })
      const { cycle } = input
      const renewal = b.subscriptionStatus === 'ACTIVE' && !!b.planId
      if (
        b.subscriptionStatus === 'PAUSED' ||
        (renewal && (plan.id !== b.planId || cycle !== b.cycle))
      )
        throw new ForbiddenException()
      const amount = cycle === 'YEARLY' ? yearlyTotal(plan) : plan.monthlyPrice
      const today = localDate(Date.now())
      const due = renewal
        ? b.nextBill!
        : ['TRIAL', 'CANCELLED'].includes(b.subscriptionStatus) &&
            b.nextBill &&
            b.nextBill > today
          ? b.nextBill
          : today
      if (
        !amount ||
        b.invoices.some(
          (i) => i.status === 'OPEN' || (i.status === 'PAID' && i.due === due),
        )
      )
        throw new ConflictException()
      const invoice = await tx.subscriptionInvoice.create({
        data: {
          businessId,
          cycle,
          plan: plan.name,
          due,
          amount,
          requestedPlanId: renewal ? null : plan.id,
          requestedPlanVersion: renewal ? null : plan.version,
        },
      })
      await tx.platformAudit.create({
        data: {
          businessId,
          actorId: userId,
          action: 'Requested invoice ' + invoice.id,
          reason: 'Owner requested ' + cycle + ' billing for ' + plan.name,
        },
      })
    })
  }
  async unfinished(userId: string, businessId: string) {
    return this.db.$transaction(
      async (tx) => {
        const member = await tx.membership.findUnique({
          where: { active: true, businessId_userId: { businessId, userId } },
        })
        if (
          !member ||
          !effectivePermissions(member).includes('OPERATIONS') ||
          (await billingAllowed(tx, userId, businessId))
        )
          throw new ForbiddenException()
        const branches = await tx.branch.findMany({
          where: {
            ...branchScope(businessId, userId, member.role),
            OR: [
              { shifts: { some: { userId, closedAt: null } } },
              { tables: { some: { sessions: { some: { settledAt: null } } } } },
            ],
          },
          select: { id: true, name: true },
        })
        const now = new Date()
        const results = []
        for (const { id: branchId, name } of branches) {
          const scope = { businessId, branchId }
          const shift = await currentShift(tx, scope, userId)
          const plays = await tx.playSession.findMany({
            where: { ...scope, settledAt: null },
            include: {
              ...playDetails,
              table: { select: { name: true, version: true } },
            },
          })
          results.push({
            branchId,
            name,
            shift: shift?.closedAt ? null : shift,
            sessions: plays.map((p) => ({
              sessionId: p.id,
              tableId: p.tableId,
              version: p.table.version,
              name: p.table.name,
              stopped: !!(p.stoppedAt || expiredAt(p, now)),
              fee: quote(p, now).fee,
              items: p.items,
            })),
          })
        }
        return closeout.parse(results)
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
}
