import { ConflictException, NotFoundException } from '@nestjs/common'
import type { Prisma } from '@rackluno/database'
import type { Scope } from '../floor/access'

type Tx = Prisma.TransactionClient
type Change = { itemId: string; delta: number; reason: string } & (
  | { kind: 'SALE' | 'REFUND'; receiptId: string }
  | { kind: 'ADJUSTMENT'; requestId?: string }
)

export function quantities(
  lines: ReadonlyArray<{ itemId: string; quantity: number }>,
) {
  const result = new Map<string, number>()
  for (const { itemId, quantity } of lines)
    result.set(itemId, (result.get(itemId) ?? 0) + quantity)
  return result
}

// Called inside the same locked branch transaction as the originating operation.
export async function move(
  tx: Tx,
  scope: Scope,
  actorId: string,
  change: Change,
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
  for (const [itemId, qty] of quantities(lines)) {
    await move(tx, scope, actorId, {
      itemId,
      delta: -qty,
      kind: 'SALE',
      receiptId,
      reason: 'Checkout',
    })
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
