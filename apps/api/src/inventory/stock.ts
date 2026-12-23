import { ConflictException, NotFoundException } from '@nestjs/common'
import type { Prisma } from '@rackluno/database'
import type { Scope } from '../floor/access'

type Tx = Prisma.TransactionClient
type Change = { itemId: string; delta: number; reason: string } & (
  | { kind: 'SALE' | 'REFUND'; receiptId: string }
  | {
      kind: 'ADJUSTMENT'
      requestId?: string
      supplierId?: string
      supplierName?: string
    }
)

export function quantities(
  lines: ReadonlyArray<{ itemId: string; quantity: number }>,
) {
  const result = new Map<string, number>()
  for (const { itemId, quantity } of lines)
    result.set(itemId, (result.get(itemId) ?? 0) + quantity)
  return result
}

// An open bill is the reservation record. Transfers keep the same session,
// while voids and settlements release units in their own transaction.
async function reservedUnits(tx: Tx, scope: Scope, ids: string[]) {
  const reserved = new Map<string, number>()
  if (!ids.length) return reserved
  const rows = await tx.orderLine.groupBy({
    by: ['itemId'],
    where: {
      ...scope,
      itemId: { in: ids },
      voidedAt: null,
      session: { is: { ...scope, settledAt: null } },
    },
    _sum: { quantity: true },
  })
  for (const row of rows) reserved.set(row.itemId, row._sum.quantity ?? 0)
  return reserved
}

export async function withStock<T extends { id: string; onHand: number }>(
  tx: Tx,
  scope: Scope,
  items: T[],
  tracked: boolean,
) {
  const held = tracked
    ? await reservedUnits(
        tx,
        scope,
        items.map((i) => i.id),
      )
    : new Map<string, number>()
  return items.map((item) => {
    const reserved = held.get(item.id) ?? 0
    return { ...item, reserved, available: Math.max(0, item.onHand - reserved) }
  })
}

// Called inside the same locked branch transaction as the originating operation.
export async function move(
  tx: Tx,
  scope: Scope,
  actorId: string,
  change: Change,
  held?: ReadonlyMap<string, number>,
) {
  const { itemId, delta } = change
  const item = await tx.menuItem.findFirst({
    where: { ...scope, id: itemId },
    select: { onHand: true },
  })
  if (!item) throw new NotFoundException()
  const balance = item.onHand + delta
  if (balance < 0 || balance > 2147483647)
    throw new ConflictException('Insufficient stock or quantity out of range')
  if (delta < 0) {
    const reservations = held ?? (await reservedUnits(tx, scope, [itemId]))
    if (balance < (reservations.get(itemId) ?? 0))
      throw new ConflictException('Stock reserved for open bills')
  }
  await tx.menuItem.update({
    where: { ...scope, id: itemId },
    data: { onHand: balance },
    select: { id: true },
  })
  return tx.stockMovement.create({
    data: { ...scope, actorId, ...change, balance, at: new Date() },
  })
}

export async function deduct(
  tx: Tx,
  scope: Scope,
  actorId: string,
  receiptId: string,
  lines: ReadonlyArray<{ itemId: string; quantity: number }>,
) {
  // The settling session is already marked settled inside this transaction.
  const sold = quantities(lines)
  const held = await reservedUnits(tx, scope, [...sold.keys()])
  for (const [itemId, qty] of sold) {
    await move(
      tx,
      scope,
      actorId,
      {
        itemId,
        delta: -qty,
        kind: 'SALE',
        receiptId,
        reason: 'Checkout',
      },
      held,
    )
  }
}

export async function reverse(
  tx: Tx,
  scope: Scope,
  actorId: string,
  receiptId: string,
  reason: string,
) {
  // Only reverse actual deductions. Legacy receipts have none.
  const sales = await tx.stockMovement.findMany({
    where: { ...scope, receiptId, kind: 'SALE' },
  })
  for (const { itemId, delta } of sales) {
    await move(tx, scope, actorId, {
      itemId,
      delta: -delta,
      kind: 'REFUND',
      receiptId,
      reason,
    })
  }
}

export function stockAlert(item: {
  archived: boolean
  onHand: number
  reserved: number
  available: number
  lowStockThreshold: number
}) {
  if (item.archived || item.available > item.lowStockThreshold) return null
  if (item.reserved > item.onHand) return 'Shortage'
  if (!item.onHand) return 'Out of stock'
  if (!item.available) return 'Fully reserved'
  return 'Low stock'
}

export async function inventoryItems(tx: Tx, scope: Scope, activeOnly = false) {
  const items = await tx.menuItem.findMany({
    where: activeOnly ? { ...scope, archived: false } : scope,
    select: {
      id: true,
      name: true,
      onHand: true,
      archived: true,
      lowStockThreshold: true,
      supplierId: true,
    },
    orderBy: { name: 'asc' },
  })
  const stock = await withStock(tx, scope, items, true)
  return stock.map((item) => ({ ...item, alert: stockAlert(item) }))
}
