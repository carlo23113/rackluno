import type { Prisma } from '@rackluno/database'
import { receiptHistory, type ReceiptHistoryQuery } from '@rackluno/shared'
import type { Scope } from '../floor/access'
import { midnight } from '../reports/period'

const pageSize = 25

export async function readHistory(
  tx: Prisma.TransactionClient,
  scope: Scope,
  query: ReceiptHistoryQuery,
  cashierId?: string,
) {
  const { search, from, to, status, kind, method, before, beforeId } = query
  const filters: Prisma.ReceiptWhereInput[] = []
  if (search) {
    // Treat SQL pattern characters in a receipt or table name literally.
    const match = {
      contains: search.replace(/[\\%_]/g, '\\$&'),
      mode: 'insensitive' as const,
    }
    filters.push({
      OR: [{ id: match }, { tableName: match }, { cashier: match }],
    })
  }
  if (before && beforeId) {
    const issuedAt = new Date(before)
    filters.push({
      OR: [{ issuedAt: { lt: issuedAt } }, { issuedAt, id: { lt: beforeId } }],
    })
  }
  const rows = await tx.receipt.findMany({
    where: {
      ...scope,
      shift: cashierId ? { userId: cashierId } : undefined,
      issuedAt: {
        gte: from ? new Date(midnight(from)) : undefined,
        lt: to ? new Date(midnight(to) + 86400000) : undefined,
      },
      refundedAt:
        status === 'paid'
          ? null
          : status === 'refunded'
            ? { not: null }
            : undefined,
      sessionId:
        kind === 'counter'
          ? null
          : kind === 'table'
            ? { not: null }
            : undefined,
      payments: method ? { some: { method } } : undefined,
      AND: filters,
    },
    select: {
      id: true,
      issuedAt: true,
      refundedAt: true,
      cashier: true,
      tableName: true,
      total: true,
      payments: { select: { method: true }, orderBy: { method: 'asc' } },
    },
    orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
    take: pageSize + 1,
  })
  return receiptHistory.parse({
    more: rows.length > pageSize,
    receipts: rows.slice(0, pageSize).map(({ payments, ...row }) => ({
      ...row,
      issuedAt: row.issuedAt.toISOString(),
      refundedAt: row.refundedAt?.toISOString() ?? null,
      total: Number(row.total),
      methods: [...new Set(payments.map((payment) => payment.method))],
    })),
  })
}
