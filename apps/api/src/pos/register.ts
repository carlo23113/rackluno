import { withStock } from '../inventory/stock'
import { rights } from '../platform/entitlements'
import { NotFoundException } from '@nestjs/common'
import { type Prisma } from '@rackluno/database'
import {
  receipt,
  register,
  tender,
  pricingSnapshot,
  type Permission,
} from '@rackluno/shared'
import { quote, breakdown } from '@rackluno/billing'
import type { Scope } from '../floor/access'

type Tx = Prisma.TransactionClient
export const playDetails = {
  pauses: { orderBy: [{ startedAt: 'asc' }, { endedAt: 'asc' }] },
  items: { where: { voidedAt: null }, orderBy: { addedAt: 'asc' } },
} satisfies Prisma.PlaySessionInclude

export async function readReceipt(
  tx: Tx,
  scope: Scope,
  id: string,
  cashierId?: string,
) {
  const row = await tx.receipt.findFirst({
    where: {
      ...scope,
      id,
      shift: cashierId ? { userId: cashierId } : undefined,
    },
    include: {
      payments: { orderBy: { method: 'asc' } },
      session: { include: playDetails },
      counterItems: { orderBy: { name: 'asc' } },
    },
  })
  if (!row) throw new NotFoundException()
  const activeMs = row.session ? quote(row.session, row.issuedAt).activeMs : 0
  const hourly = row.session?.hourly ?? 0
  return receipt.parse({
    ...row,
    issuedAt: row.issuedAt.toISOString(),
    refundedAt: row.refundedAt?.toISOString() ?? null,
    fee: Number(row.fee),
    pricing: row.session ? pricingSnapshot.parse(row.session.pricing) : null,
    overtimeMs: row.session
      ? breakdown(row.session, row.issuedAt).overtimeMs
      : 0,
    discountPercent: row.session?.discountPercent ?? 0,
    discount: row.session ? breakdown(row.session, row.issuedAt).discount : 0,
    total: Number(row.total),
    hourly,
    activeMs,
    items: row.session?.items ?? row.counterItems,
    payments: row.payments.map((p) => ({
      method: p.method,
      source: p.source,
      amount: Number(p.amount),
    })),
  })
}

export async function currentShift(tx: Tx, scope: Scope, userId: string) {
  const shift = await tx.shift.findFirst({
    where: { ...scope, userId },
    orderBy: { openedAt: 'desc' },
  })
  if (!shift) return null
  const grouped = (filter: Prisma.ReceiptWhereInput) =>
    tx.payment.groupBy({
      by: ['method'],
      where: { ...scope, receipt: filter },
      _sum: { amount: true },
    })
  const sales = await grouped({ shiftId: shift.id })
  const refunds = await grouped({ refundShiftId: shift.id })
  const totals = tender.options.map((method) => {
    const gross = Number(
      sales.find((s) => s.method === method)?._sum.amount ?? 0,
    )
    const reversed = Number(
      refunds.find((s) => s.method === method)?._sum.amount ?? 0,
    )
    return { method, sales: gross, refunds: reversed, net: gross - reversed }
  })
  const expected =
    Number(shift.opening) + totals.find((t) => t.method === 'CASH')!.net
  const counted = shift.counted === null ? null : Number(shift.counted)
  return {
    id: shift.id,
    openedAt: shift.openedAt.toISOString(),
    closedAt: shift.closedAt?.toISOString() ?? null,
    opening: Number(shift.opening),
    expected,
    counted,
    variance: counted === null ? null : counted - expected,
    totals,
  }
}

export async function readRegister(
  tx: Tx,
  scope: Scope,
  userId: string,
  permissions: Permission[],
) {
  const items = await tx.menuItem.findMany({
    where: { ...scope, archived: false },
    omit: { photo: true, purchaseCost: true },
    orderBy: { name: 'asc' },
  })
  const tracked = (await rights(tx, scope.businessId)).features.includes(
    'INVENTORY',
  )
  const menu = await withStock(tx, scope, items, tracked)
  if (!permissions.includes('OPERATIONS'))
    return register.parse({ menu, shift: null, receipts: [] })
  const shift = await currentShift(tx, scope, userId)
  const rows = await tx.receipt.findMany({
    where: {
      ...scope,
      shift: !permissions.includes('REGISTER_ADMIN') ? { userId } : undefined,
    },
    take: 30,
    orderBy: { issuedAt: 'desc' },
    select: {
      id: true,
      tableName: true,
      total: true,
      issuedAt: true,
      refundedAt: true,
    },
  })
  return register.parse({
    menu,
    shift,
    receipts: rows.map((r) => ({
      ...r,
      total: Number(r.total),
      issuedAt: r.issuedAt.toISOString(),
      refundedAt: r.refundedAt?.toISOString() ?? null,
    })),
  })
}
