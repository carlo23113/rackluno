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
import { posResult, type PosCommand } from '@rackluno/shared'
import { balances, itemTotal, quote, expiredAt } from '@rackluno/billing'
import { deduct, reverse, move, quantities } from '../inventory/stock'
import { Database } from '../db'
import { authorize, type Scope } from '../floor/access'
import { FloorEvents } from '../floor/floor.events'
import { readReceipt, readRegister, playDetails } from './register'

type Tx = Prisma.TransactionClient
type Checkout = Extract<PosCommand, { action: 'checkout' }>

@Injectable()
export class PosService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(FloorEvents) private events: FloorEvents,
  ) {}

  read(actor: string, scope: Scope) {
    return this.db.$transaction(
      async (tx) =>
        readRegister(tx, scope, actor, await authorize(tx, actor, scope)),
      { isolationLevel: 'RepeatableRead' },
    )
  }
  receipt(actor: string, scope: Scope, id: string) {
    return this.db.$transaction(
      async (tx) => {
        const role = await authorize(tx, actor, scope)
        if (role === 'STAFF') throw new ForbiddenException()
        return readReceipt(
          tx,
          scope,
          id,
          role === 'CASHIER' ? actor : undefined,
        )
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }

  async execute(actorId: string, scope: Scope, cmd: PosCommand) {
    try {
      const result = await this.db.$transaction(async (tx) => {
        const role = await authorize(tx, actorId, scope)
        if (role === 'STAFF' && cmd.action !== 'order')
          throw new ForbiddenException()
        if (
          ['void', 'refund', 'menu'].includes(cmd.action) &&
          role !== 'OWNER' &&
          role !== 'MANAGER'
        )
          throw new ForbiddenException()
        // Use the same lock as floor changes so stop, transfer and checkout cannot race.
        await tx.$queryRaw`SELECT id FROM "Branch" WHERE id=${scope.branchId} AND "businessId"=${scope.businessId} FOR UPDATE`
        const applied =
          cmd.action === 'checkout'
            ? await this.checkout(tx, scope, actorId, cmd)
            : { id: await this.change(tx, scope, actorId, cmd), replay: false }
        if (!applied.replay) {
          await tx.audit.create({
            data: {
              ...scope,
              actorId,
              targetId: applied.id,
              action: 'POS_' + cmd.action.toUpperCase(),
              reason: 'reason' in cmd ? cmd.reason : 'Register ' + cmd.action,
            },
          })
        }
        const receipt =
          cmd.action === 'checkout' || cmd.action === 'refund'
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
        branch: true,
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
    cmd: Exclude<PosCommand, Checkout>,
  ) {
    switch (cmd.action) {
      case 'menu': {
        const item = await tx.menuItem.create({
          data: { ...scope, name: cmd.name, price: cmd.price },
        })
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
      case 'order': {
        const play = await this.play(tx, scope, cmd)
        if (play.stoppedAt || expiredAt(play, new Date()))
          throw new ConflictException()
        const item = await tx.menuItem.findFirst({
          where: { ...scope, id: cmd.itemId },
        })
        if (!item) throw new NotFoundException()
        if (
          (quantities(play.items).get(item.id) ?? 0) + cmd.quantity >
          item.onHand
        )
          throw new ConflictException('Insufficient stock')
        return (
          await tx.orderLine.create({
            data: {
              ...scope,
              sessionId: play.id,
              itemId: item.id,
              name: item.name,
              price: item.price,
              quantity: cmd.quantity,
            },
          })
        ).id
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
    const play = await this.play(tx, scope, cmd)
    const issuedAt = new Date()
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
    const total = fee + itemTotal(play.items)
    if (!balances(total, payments))
      throw new BadRequestException('Tender must match the bill')
    const receipt = await tx.receipt.create({
      data: {
        ...scope,
        issuedAt,
        sessionId: play.id,
        shiftId: shift.id,
        checkoutKey: cmd.checkoutKey,
        fingerprint,
        cashier: shift.cashier.user.email,
        branchName: shift.branch.name,
        tableName: play.table.name,
        fee,
        total,
      },
    })
    await deduct(tx, scope, actorId, receipt.id, play.items)
    if (payments.length)
      await tx.payment.createMany({
        data: payments.map((p) => ({
          ...scope,
          receiptId: receipt.id,
          method: p.method,
          amount: p.amount,
        })),
      })
    await tx.playSession.update({
      where: { ...scope, id: play.id },
      data: { settledAt: issuedAt, stoppedAt, finalFee: BigInt(fee) },
    })
    return { id: receipt.id, replay: false }
  }
}
