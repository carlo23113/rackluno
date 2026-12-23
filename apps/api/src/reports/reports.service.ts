import { requireFeature } from '../platform/entitlements'
import { effectivePermissions } from '@rackluno/shared'
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common'
import {
  dailyClosing,
  type ClosingQuery,
  type ReportQuery,
} from '@rackluno/shared'
import type { Prisma } from '@rackluno/database'
import { authorize } from '../floor/access'
import { reconcileDrawers } from './closing'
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

async function financials(
  tx: Prisma.TransactionClient,
  scope: { businessId: string; branchId: string | { in: string[] } },
  query: ReportQuery,
  window: { gte: Date; lt: Date },
) {
  const receipts = await tx.receipt.findMany({
    where: {
      ...scope,
      AND: [
        {
          OR: [{ sessionId: null }, { session: { settledAt: { not: null } } }],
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
  return { receipts, expenses }
}

@Injectable()
export class ReportsService {
  constructor(@Inject(Database) private db: Database) {}
  async closing(
    userId: string,
    businessId: string,
    { branchId, date }: ClosingQuery,
  ) {
    const scope = { businessId, branchId }
    const query: ReportQuery = {
      branchId,
      from: date,
      to: date,
      interval: 'daily',
      costPercent: 0,
    }
    const snapshot = await this.db.$transaction(
      async (tx) => {
        const permissions = await authorize(tx, userId, scope, 'snapshot')
        if (!permissions.includes('REPORTS')) throw new ForbiddenException()
        await requireFeature(tx, businessId, 'REPORTS')
        const now = new Date()
        if (date > localDate(now.getTime())) throw new BadRequestException()
        const { start, end } = range(query, now)
        const window = { gte: new Date(start), lt: new Date(end) }
        const branch = await tx.branch.findFirstOrThrow({
          where: { businessId, id: branchId },
          select: { id: true, name: true },
        })
        const data = await financials(tx, scope, query, window)
        const unsettled = await tx.playSession.count({
          where: {
            ...scope,
            startedAt: { lt: window.lt },
            OR: [{ settledAt: null }, { settledAt: { gte: window.lt } }],
          },
        })
        const payments = {
          where: { ...scope, method: 'CASH' as const },
          select: { amount: true },
        }
        const shifts = await tx.shift.findMany({
          where: {
            ...scope,
            openedAt: { lt: window.lt },
            OR: [{ closedAt: null }, { closedAt: { gte: window.gte } }],
          },
          orderBy: [{ openedAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            opening: true,
            counted: true,
            openedAt: true,
            closedAt: true,
            cashier: { select: { user: { select: { email: true } } } },
            sales: {
              where: { ...scope, issuedAt: { lt: window.lt } },
              select: { issuedAt: true, payments },
            },
            refunds: {
              where: { ...scope, refundedAt: { lt: window.lt } },
              select: { refundedAt: true, payments },
            },
          },
        })
        return { data, branch, now, window, unsettled, shifts }
      },
      { isolationLevel: 'RepeatableRead', timeout: 15000 },
    )
    const { data, branch, now, window, unsettled, shifts } = snapshot
    const report = summarize(query, now, {
      ...data,
      branches: [{ ...branch, tables: [] }],
      plays: [],
      activity: [],
    })
    const netCash = report.payments.find((p) => p.method === 'CASH')!.net
    return dailyClosing.parse({
      ...report,
      branchId,
      branch: branch.name,
      date,
      cutoff: window.lt.toISOString(),
      unsettled,
      ...reconcileDrawers(shifts, window.gte, window.lt, netCash),
    })
  }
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
        const { receipts, expenses } = await financials(
          tx,
          scope,
          query,
          window,
        )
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
