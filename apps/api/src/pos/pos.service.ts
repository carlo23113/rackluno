import { readHistory } from './history'
import { billingAllowed, subscriptionRequired } from '../subscriptions/access'
import { requireFeature, rights } from '../platform/entitlements'
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { createHash } from 'node:crypto'
import { Prisma } from '@rackluno/database'
import {
  receiptDetails,
  product,
  posResult,
  type PosCommand,
  type ReceiptHistoryQuery,
  type ProductCommand,
} from '@rackluno/shared'
import { balances, itemTotal, quote, expiredAt } from '@rackluno/billing'
import { deduct, reverse, move, withStock } from '../inventory/stock'
import { Database } from '../db'
import { authorize, type Scope } from '../floor/access'
import { FloorEvents } from '../floor/floor.events'
import { readReceipt, readRegister, playDetails } from './register'

type Tx = Prisma.TransactionClient
type Checkout = Extract<PosCommand, { checkoutKey: string }>

@Injectable()
export class PosService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(FloorEvents) private events: FloorEvents,
  ) {}

  read(actor: string, scope: Scope) {
    return this.db.$transaction(
      async (tx) => {
        const permissions = await authorize(tx, actor, scope, 'snapshot')
        await requireFeature(tx, scope.businessId, 'POS')
        return readRegister(tx, scope, actor, permissions)
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
  products(actor: string, scope: Scope) {
    return this.db.$transaction(
      async (tx) => {
        const permissions = await authorize(tx, actor, scope, 'snapshot')
        await requireFeature(tx, scope.businessId, 'POS')
        if (!permissions.includes('PRODUCTS')) throw new ForbiddenException()
        const rows = await tx.menuItem.findMany({
          where: scope,
          omit: { photo: true },
          orderBy: { name: 'asc' },
        })
        const tracked = (await rights(tx, scope.businessId)).features.includes(
          'INVENTORY',
        )
        return product.array().parse(await withStock(tx, scope, rows, tracked))
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
  private withReceiptAccess<T>(
    actor: string,
    scope: Scope,
    read: (tx: Tx, cashierId?: string) => Promise<T>,
  ) {
    return this.db.$transaction(
      async (tx) => {
        const permissions = await authorize(tx, actor, scope, 'snapshot')
        await requireFeature(tx, scope.businessId, 'POS')
        if (!permissions.includes('OPERATIONS')) throw new ForbiddenException()
        return read(
          tx,
          permissions.includes('REGISTER_ADMIN') ? undefined : actor,
        )
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
  receipt(actor: string, scope: Scope, id: string) {
    return this.withReceiptAccess(actor, scope, (tx, cashierId) =>
      readReceipt(tx, scope, id, cashierId),
    )
  }
  history(actor: string, scope: Scope, query: ReceiptHistoryQuery) {
    return this.withReceiptAccess(actor, scope, (tx, cashierId) =>
      readHistory(tx, scope, query, cashierId),
    )
  }

  async execute(
    actorId: string,
    scope: Scope,
    cmd: PosCommand | ProductCommand,
  ) {
    try {
      const result = await this.db.$transaction(async (tx) => {
        const permissions = await authorize(tx, actorId, scope)
        if (
          cmd.action === 'menu' ||
          cmd.action === 'editProduct' ||
          cmd.action === 'archiveProduct'
        ) {
          if (!permissions.includes('PRODUCTS')) throw new ForbiddenException()
        } else {
          if (!permissions.includes('OPERATIONS') && cmd.action !== 'order')
            throw new ForbiddenException()
          if (
            (cmd.action === 'void' || cmd.action === 'refund') &&
            !permissions.includes('REGISTER_ADMIN')
          )
            throw new ForbiddenException()
        }
        // Use the same lock as floor changes so stop, transfer and checkout cannot race.
        await tx.$queryRaw`SELECT id FROM "Branch" WHERE id=${scope.branchId} AND "businessId"=${scope.businessId} FOR UPDATE`
        await tx.$queryRaw`SELECT id FROM "Business" WHERE id=${scope.businessId} FOR SHARE`
        await requireFeature(tx, scope.businessId, 'POS')
        if (
          !['checkout', 'close', 'void'].includes(cmd.action) &&
          !(await billingAllowed(tx, actorId, scope.businessId))
        ) {
          // A cashier may need a drawer to settle a stopped table after expiry.
          if (
            cmd.action !== 'open' ||
            !(await tx.playSession.findFirst({
              where: { ...scope, settledAt: null },
            }))
          )
            subscriptionRequired()
        }
        const applied =
          'checkoutKey' in cmd
            ? await this.checkout(tx, scope, actorId, cmd)
            : {
                id: await this.change(tx, scope, actorId, cmd),
                replay: false,
              }
        if (!applied.replay) {
          await tx.audit.create({
            data: {
              ...scope,
              actorId,
              targetId: applied.id,
              action:
                cmd.action === 'archiveProduct'
                  ? cmd.archived
                    ? 'POS_ARCHIVE'
                    : 'POS_RESTORE'
                  : 'POS_' + cmd.action.toUpperCase(),
              reason: 'reason' in cmd ? cmd.reason : 'Register ' + cmd.action,
            },
          })
        }
        const receipt =
          'checkoutKey' in cmd || cmd.action === 'refund'
            ? await readReceipt(tx, scope, applied.id)
            : null
        return { replay: applied.replay, body: posResult.parse({ receipt }) }
      })
      if (!result.replay) await this.events.changed(scope)
      return result.body
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new ConflictException()
      throw e
    }
  }

  private async requireShift(tx: Tx, scope: Scope, userId: string, id: string) {
    const shift = await tx.shift.findFirst({
      where: { ...scope, id, userId, closedAt: null },
      include: {
        branch: {
          include: {
            business: {
              select: {
                name: true,
                address: true,
                contactEmail: true,
                phone: true,
                receiptFooter: true,
                operatingHours: true,
              },
            },
          },
        },
        cashier: { select: { user: { select: { email: true } } } },
      },
    })
    if (!shift) throw new ConflictException('Open your shift first')
    return shift
  }

  private async play(
    tx: Tx,
    scope: Scope,
    cmd: Extract<PosCommand, { sessionId: string }>,
  ) {
    const play = await tx.playSession.findFirst({
      where: {
        ...scope,
        id: cmd.sessionId,
        tableId: cmd.tableId,
        settledAt: null,
      },
      include: { table: true, ...playDetails },
    })
    if (!play) throw new NotFoundException()
    if (play.table.version !== cmd.version) throw new ConflictException()
    await tx.floorTable.update({
      where: { ...scope, id: cmd.tableId },
      data: { version: { increment: 1 } },
    })
    return play
  }

  private async change(
    tx: Tx,
    scope: Scope,
    userId: string,
    cmd: Exclude<PosCommand, Checkout> | ProductCommand,
  ) {
    switch (cmd.action) {
      case 'archiveProduct':
      case 'editProduct': {
        const item = await tx.menuItem.findFirst({
          where: { ...scope, id: cmd.itemId },
          select: { archived: true, version: true },
        })
        if (!item) throw new NotFoundException()
        if (
          item.version !== cmd.version ||
          (cmd.action === 'editProduct'
            ? item.archived
            : item.archived === cmd.archived)
        )
          throw new ConflictException()
        const changes =
          cmd.action === 'archiveProduct'
            ? { archived: cmd.archived }
            : {
                name: cmd.name,
                category: cmd.category,
                price: cmd.price,
                purchaseCost: cmd.purchaseCost,
                thumbnail: cmd.thumbnail,
              }
        await tx.menuItem.update({
          where: { ...scope, id: cmd.itemId },
          data: { ...changes, version: { increment: 1 } },
          select: { id: true },
        })
        return cmd.itemId
      }
      case 'menu': {
        const item = await tx.menuItem.create({
          data: {
            ...scope,
            name: cmd.name,
            price: cmd.price,
            purchaseCost: cmd.purchaseCost,
            category: cmd.category,
            thumbnail: cmd.thumbnail,
          },
          select: { id: true },
        })
        if (cmd.openingStock)
          await requireFeature(tx, scope.businessId, 'INVENTORY')
        if (cmd.openingStock)
          await move(tx, scope, userId, {
            itemId: item.id,
            kind: 'ADJUSTMENT',
            delta: cmd.openingStock,
            reason: 'Opening stock',
          })
        return item.id
      }
      case 'open':
        return (
          await tx.shift.create({
            data: {
              ...scope,
              userId,
              opening: cmd.opening,
              openedAt: new Date(),
            },
          })
        ).id
      case 'close':
        await this.requireShift(tx, scope, userId, cmd.shiftId)
        await tx.shift.update({
          where: { ...scope, id: cmd.shiftId },
          data: { closedAt: new Date(), counted: cmd.counted },
        })
        return cmd.shiftId
      case 'refund': {
        await this.requireShift(tx, scope, userId, cmd.shiftId)
        const row = await tx.receipt.findFirst({
          where: { ...scope, id: cmd.receiptId },
          include: { payments: true },
        })
        if (!row) throw new NotFoundException()
        if (
          row.refundedAt ||
          !row.total ||
          row.payments.some((p) => p.source !== 'MANUAL')
        )
          throw new ConflictException()
        await reverse(tx, scope, userId, row.id, cmd.reason)
        await tx.receipt.update({
          where: { ...scope, id: row.id },
          data: { refundedAt: new Date(), refundShiftId: cmd.shiftId },
        })
        return row.id
      }
      case 'basket':
      case 'order': {
        const play = await this.play(tx, scope, cmd)
        if (play.stoppedAt || expiredAt(play, new Date()))
          throw new ConflictException()
        const lines = await this.priceCart(
          tx,
          scope,
          cmd.action === 'order' ? [cmd] : cmd.items,
        )
        const saved = await tx.orderLine.createManyAndReturn({
          data: lines.map((line) => ({
            ...scope,
            sessionId: play.id,
            ...line,
          })),
          select: { id: true },
        })
        return saved[0]!.id
      }
      case 'void': {
        const play = await this.play(tx, scope, cmd)
        if (!play.items.some((line) => line.id === cmd.lineId))
          throw new NotFoundException()
        await tx.orderLine.update({
          where: { ...scope, id: cmd.lineId, sessionId: play.id },
          data: { voidedAt: new Date() },
        })
        return cmd.lineId
      }
    }
  }

  private async checkout(tx: Tx, scope: Scope, actorId: string, cmd: Checkout) {
    const payments = [...cmd.payments].sort((a, b) =>
      a.method.localeCompare(b.method),
    )
    const fingerprint = createHash('sha256')
      .update(JSON.stringify({ actorId, ...cmd, payments }))
      .digest('hex')
    // A committed checkout can be retried even after the table is reused or the shift closes.
    const prior = await tx.receipt.findFirst({
      where: { ...scope, checkoutKey: cmd.checkoutKey },
    })
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw new ConflictException()
      return { id: prior.id, replay: true }
    }
    const shift = await this.requireShift(tx, scope, actorId, cmd.shiftId)
    const issuedAt = new Date()
    const { sessionId, tableName, fee, items } =
      cmd.action === 'counter'
        ? {
            sessionId: null,
            tableName: 'Counter sale',
            fee: 0,
            items: await this.priceCart(tx, scope, cmd.items),
          }
        : await this.settlePlay(tx, scope, cmd, issuedAt)
    const total = fee + itemTotal(items)
    if (!balances(total, payments))
      throw new BadRequestException('Tender must match the bill')
    const receipt = await tx.receipt.create({
      data: {
        ...scope,
        issuedAt,
        sessionId,
        shiftId: shift.id,
        checkoutKey: cmd.checkoutKey,
        fingerprint,
        cashier: shift.cashier.user.email,
        branchName: shift.branch.name,
        storeDetails: receiptDetails(shift.branch.business, shift.branch),
        tableName,
        fee,
        total,
      },
    })
    if (!sessionId)
      await tx.orderLine.createMany({
        data: items.map(({ itemId, quantity, name, price, purchaseCost }) => ({
          purchaseCost,
          ...scope,
          receiptId: receipt.id,
          itemId,
          quantity,
          name,
          price,
        })),
      })
    if ((await rights(tx, scope.businessId)).features.includes('INVENTORY'))
      await deduct(tx, scope, actorId, receipt.id, items)
    if (payments.length)
      await tx.payment.createMany({
        data: payments.map((p) => ({
          ...scope,
          receiptId: receipt.id,
          method: p.method,
          amount: p.amount,
        })),
      })
    return { id: receipt.id, replay: false }
  }

  private async priceCart(
    tx: Tx,
    scope: Scope,
    items: ReadonlyArray<{ itemId: string; quantity: number }>,
  ) {
    const menu = await tx.menuItem.findMany({
      omit: { photo: true },
      where: {
        ...scope,
        archived: false,
        id: { in: items.map((line) => line.itemId) },
      },
    })
    const tracked = (await rights(tx, scope.businessId)).features.includes(
      'INVENTORY',
    )
    const stock = await withStock(tx, scope, menu, tracked)
    const byId = new Map(stock.map((item) => [item.id, item]))
    return items.map(({ itemId, quantity }) => {
      const item = byId.get(itemId)
      if (!item) throw new NotFoundException()
      if (tracked && quantity > item.available)
        throw new ConflictException('Insufficient stock')
      return {
        itemId,
        quantity,
        name: item.name,
        price: item.price,
        purchaseCost: item.purchaseCost,
      }
    })
  }

  private async settlePlay(
    tx: Tx,
    scope: Scope,
    cmd: Extract<Checkout, { action: 'checkout' }>,
    issuedAt: Date,
  ) {
    const play = await this.play(tx, scope, cmd)
    const stoppedAt = play.stoppedAt ?? expiredAt(play, issuedAt)
    if (!stoppedAt) throw new ConflictException()
    const { fee } = quote(play, issuedAt)
    if (play.stoppedAt && BigInt(fee) !== play.finalFee)
      throw new ConflictException()
    // A deadline is authoritative even when every client was offline at expiry.
    if (!play.stoppedAt)
      await tx.playPause.updateMany({
        where: { ...scope, sessionId: play.id, endedAt: null },
        data: { endedAt: stoppedAt },
      })
    await tx.playSession.update({
      where: { ...scope, id: play.id },
      data: { settledAt: issuedAt, stoppedAt, finalFee: BigInt(fee) },
    })
    return {
      sessionId: play.id,
      tableName: play.table.name,
      fee,
      items: play.items,
    }
  }
}
