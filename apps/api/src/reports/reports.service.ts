import { requireFeature } from '../platform/entitlements'
import { effectivePermissions } from '@rackluno/shared'
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common'
import type { ReportQuery } from '@rackluno/shared'
import { branchScope } from '../branches/access'
import { Database } from '../db'
import { localDate, range } from './period'
import { summarize } from './summary'

// Stable line order keeps allocated rounding cents on the same product on refund.
const saleLines = {
  orderBy: [{ itemId: 'asc' }, { id: 'asc' }],
  select: {
    itemId: true,
    name: true,
    quantity: true,
    price: true,
    purchaseCost: true,
  },
} satisfies import('@rackluno/database').Prisma.OrderLineFindManyArgs

@Injectable()
export class ReportsService {
  constructor(@Inject(Database) private db: Database) {}
  async read(userId: string, businessId: string, query: ReportQuery) {
    const { data, now } = await this.db.$transaction(
      async (tx) => {
        const member = await tx.membership.findUnique({
          where: { active: true, businessId_userId: { businessId, userId } },
        })
        if (!member || !effectivePermissions(member).includes('REPORTS'))
          throw new ForbiddenException()
        await requireFeature(tx, businessId, 'REPORTS')
        const branches = await tx.branch.findMany({
          where: {
            ...branchScope(businessId, userId, member.role),
            id: query.branchId,
          },
          select: {
            id: true,
            name: true,
            tables: {
              select: { id: true, name: true },
              orderBy: { name: 'asc' },
            },
          },
          orderBy: { name: 'asc' },
        })
        if (!branches.length) throw new ForbiddenException()
        const scope = {
          businessId,
          branchId: { in: branches.map((b) => b.id) },
        }
        const now = new Date()
        if (query.to > localDate(now.getTime())) throw new BadRequestException()
        const { start, end } = range(query, now)
        const window = { gte: new Date(start), lt: new Date(end) }
        const receipts = await tx.receipt.findMany({
          where: {
            ...scope,
            AND: [
              {
                OR: [
                  { sessionId: null },
                  { session: { settledAt: { not: null } } },
                ],
              },
            ],
            OR: [{ issuedAt: window }, { refundedAt: window }],
          },
          orderBy: { issuedAt: 'desc' },
          select: {
            branchId: true,
            issuedAt: true,
            refundedAt: true,
            total: true,
            fee: true,
            counterItems: saleLines,
            session: {
              select: {
                tableId: true,
                finalFee: true,
                items: {
                  where: { voidedAt: null },
                  ...saleLines,
                },
              },
            },
            payments: { select: { method: true, amount: true } },
          },
        })
        const plays = await tx.playSession.findMany({
          where: {
            ...scope,
            startedAt: { lt: window.lt },
            OR: [{ stoppedAt: null }, { stoppedAt: { gt: window.gte } }],
          },
          select: {
            branchId: true,
            startedAt: true,
            stoppedAt: true,
            plannedEnd: true,
            overtime: true,
            pauses: {
              orderBy: { startedAt: 'asc' },
              select: { startedAt: true, endedAt: true },
            },
          },
        })
        const expenses = await tx.expense.findMany({
          where: {
            ...scope,
            spentOn: { gte: new Date(query.from), lte: new Date(query.to) },
            voidedAt: null,
          },
          select: {
            branchId: true,
            spentOn: true,
            category: true,
            amount: true,
          },
        })
        const groups = await tx.audit.groupBy({
          by: ['actorId', 'action'],
          where: { ...scope, at: window },
          _count: { _all: true },
        })
        const actors = await tx.membership.findMany({
          where: { businessId, userId: { in: groups.map((g) => g.actorId) } },
          select: { userId: true, user: { select: { email: true } } },
        })
        const names = new Map(actors.map((a) => [a.userId, a.user.email]))
        const activity = groups.map((g) => ({
          email: names.get(g.actorId)!,
          action: g.action,
          count: g._count._all,
        }))
        return { now, data: { branches, receipts, plays, expenses, activity } }
      },
      { isolationLevel: 'RepeatableRead', timeout: 15000 },
    )
    return summarize(query, now, data)
  }
}
