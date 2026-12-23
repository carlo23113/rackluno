import { requireFeature } from '../platform/entitlements'
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import type { Prisma } from '@rackluno/database'
import {
  inventory,
  stockAlertCount,
  type InventoryCommand,
  type HistoryPages,
} from '@rackluno/shared'
import { Database } from '../db'
import { authorize, type Scope } from '../floor/access'
import { FloorEvents } from '../floor/floor.events'
import { activeSupplier, changeSupplier } from './suppliers'
import { move, inventoryItems } from './stock'

type Tx = Prisma.TransactionClient
const limit = 20
const actor = { select: { user: { select: { email: true } } } }
async function check(
  tx: Tx,
  scope: Scope,
  userId: string,
  mode: 'snapshot' | 'lock' = 'lock',
) {
  const permissions = await authorize(tx, userId, scope, mode)
  await requireFeature(tx, scope.businessId, 'INVENTORY')
  if (!permissions.includes('INVENTORY')) throw new ForbiddenException()
}

@Injectable()
export class InventoryService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(FloorEvents) private events: FloorEvents,
  ) {}
  alerts(actorId: string, scope: Scope) {
    return this.db.$transaction(
      async (tx) => {
        await check(tx, scope, actorId, 'snapshot')
        const items = await inventoryItems(tx, scope, true)
        return stockAlertCount.parse({
          count: items.filter((item) => item.alert).length,
        })
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
  read(actorId: string, scope: Scope, pages: HistoryPages) {
    return this.db.$transaction(
      async (tx) => {
        await check(tx, scope, actorId, 'snapshot')
        const items = await inventoryItems(tx, scope)
        const rows = await tx.stockMovement.findMany({
          where: scope,
          include: { actor, item: { select: { name: true } } },
          orderBy: [{ at: 'desc' }, { id: 'desc' }],
          skip: (pages.stock - 1) * limit,
          take: limit + 1,
        })
        const expenses = await tx.expense.findMany({
          where: scope,
          include: { actor, approver: actor },
          orderBy: [{ spentOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
          skip: (pages.expenses - 1) * limit,
          take: limit + 1,
        })
        return inventory.parse({
          items,
          suppliers: await tx.supplier.findMany({
            where: scope,
            orderBy: { name: 'asc' },
          }),
          moreStock: rows.length > limit,
          moreExpenses: expenses.length > limit,
          movements: rows.slice(0, limit).map((r) => ({
            ...r,
            actor: r.actor.user.email,
            name: r.item.name,
            at: r.at.toISOString(),
          })),
          expenses: expenses.slice(0, limit).map((e) => ({
            ...e,
            actor: e.actor.user.email,
            approver: e.approver?.user.email ?? null,
            amount: Number(e.amount),
            spentOn: e.spentOn.toISOString().slice(0, 10),
            voidedAt: e.voidedAt?.toISOString() ?? null,
          })),
        })
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
  async execute(actorId: string, scope: Scope, cmd: InventoryCommand) {
    const result = await this.db.$transaction(async (tx) => {
      await check(tx, scope, actorId)
      await tx.$queryRaw`SELECT id FROM "Branch" WHERE id=${scope.branchId} AND "businessId"=${scope.businessId} FOR UPDATE`
      const result = await this.record(tx, scope, actorId, cmd)
      if (!result.replay)
        await tx.audit.create({
          data: {
            ...scope,
            actorId,
            targetId: result.id,
            action: {
              threshold: 'STOCK_THRESHOLD_SET',
              addSupplier: 'SUPPLIER_CREATE',
              editSupplier: 'SUPPLIER_EDIT',
              archiveSupplier:
                cmd.action === 'archiveSupplier' && cmd.archived
                  ? 'SUPPLIER_ARCHIVE'
                  : 'SUPPLIER_RESTORE',
              assignSupplier: 'SUPPLIER_ASSIGN',
              adjust: 'STOCK_ADJUST',
              expense: 'EXPENSE_CREATE',
              voidExpense: 'EXPENSE_VOID',
            }[cmd.action],
            reason:
              cmd.action === 'threshold'
                ? 'Low-stock alert changed from ' +
                  cmd.previous +
                  ' to ' +
                  cmd.threshold +
                  ' available units'
                : cmd.action === 'expense'
                  ? cmd.description
                  : cmd.reason,
          },
        })
      return result
    })
    if (!result.replay) await this.events.changed(scope)
    return { id: result.id }
  }
  private async record(
    tx: Tx,
    scope: Scope,
    actorId: string,
    cmd: InventoryCommand,
  ) {
    if (
      cmd.action === 'addSupplier' ||
      cmd.action === 'editSupplier' ||
      cmd.action === 'archiveSupplier' ||
      cmd.action === 'assignSupplier'
    )
      return changeSupplier(tx, scope, cmd)
    if (cmd.action === 'threshold') {
      const where = { ...scope, id: cmd.itemId, archived: false }
      const item = await tx.menuItem.findFirst({
        where,
        select: { lowStockThreshold: true },
      })
      if (!item) throw new NotFoundException()
      if (item.lowStockThreshold === cmd.threshold)
        return { id: cmd.itemId, replay: true }
      if (item.lowStockThreshold !== cmd.previous) throw new ConflictException()
      await tx.menuItem.update({
        where,
        data: { lowStockThreshold: cmd.threshold },
        select: { id: true },
      })
      return { id: cmd.itemId, replay: false }
    }
    if (cmd.action === 'adjust') {
      const { requestId, itemId, delta, reason } = cmd
      const old = await tx.stockMovement.findFirst({
        where: { ...scope, requestId },
      })
      if (old) {
        if (
          old.actorId !== actorId ||
          old.itemId !== itemId ||
          old.delta !== delta ||
          old.supplierId !== (cmd.supplierId ?? null) ||
          old.reason !== reason
        )
          throw new ConflictException()
        return { id: old.id, replay: true }
      }
      if (cmd.supplierId && delta < 0) throw new BadRequestException()
      const supplier = cmd.supplierId
        ? await activeSupplier(tx, scope, cmd.supplierId)
        : undefined
      const entry = await move(tx, scope, actorId, {
        supplierId: cmd.supplierId,
        supplierName: supplier?.name,
        kind: 'ADJUSTMENT',
        requestId,
        itemId,
        delta,
        reason,
      })
      return { id: entry.id, replay: false }
    }
    if (cmd.action === 'expense') {
      const { requestId, amount, category, description } = cmd
      const spentOn = new Date(cmd.spentOn)
      const old = await tx.expense.findFirst({ where: { ...scope, requestId } })
      if (old) {
        if (
          old.actorId !== actorId ||
          old.amount !== BigInt(amount) ||
          old.description !== description ||
          old.category !== category ||
          old.spentOn.getTime() !== spentOn.getTime()
        )
          throw new ConflictException()
        return { id: old.id, replay: true }
      }
      const expense = await tx.expense.create({
        data: {
          ...scope,
          actorId,
          requestId,
          amount,
          category,
          description,
          spentOn,
        },
      })
      return { id: expense.id, replay: false }
    }
    const where = { ...scope, id: cmd.expenseId }
    const expense = await tx.expense.findFirst({ where })
    if (!expense) throw new NotFoundException()
    if (expense.voidedAt) throw new ConflictException()
    await tx.expense.update({
      where,
      data: { voidedBy: actorId, voidedAt: new Date(), voidReason: cmd.reason },
    })
    return { id: expense.id, replay: false }
  }
}
