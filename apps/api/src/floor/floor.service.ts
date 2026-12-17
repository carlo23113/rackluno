import {
  Inject,
  Injectable,
  ForbiddenException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common'
import { Prisma } from '@rackluno/database'
import { floorSnapshot, type FloorCommand } from '@rackluno/shared'
import { quote, endAfter, expiredAt } from '@rackluno/billing'
import { Database } from '../db'
import { authorize, type Scope } from './access'
import { FloorEvents } from './floor.events'

const include = {
  sessions: {
    where: { settledAt: null },
    include: {
      reservation: { select: { id: true } },
      items: { where: { voidedAt: null }, orderBy: { addedAt: 'asc' } },
      pauses: { orderBy: [{ startedAt: 'asc' }, { endedAt: 'asc' }] },
    },
  },
} satisfies Prisma.FloorTableInclude

@Injectable()
export class FloorService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(FloorEvents) private events: FloorEvents,
  ) {}

  async read(actor: string, scope: Scope) {
    return this.db.$transaction(
      async (tx) => {
        await authorize(tx, actor, scope)
        const rows = await tx.floorTable.findMany({
          where: scope,
          include: {
            ...include,
            reservations: {
              where: { cancelledAt: null, endsAt: { gt: new Date() } },
              orderBy: { startsAt: 'asc' },
              take: 1,
              select: { startsAt: true, endsAt: true },
            },
          },
          orderBy: { name: 'asc' },
        })
        const now = new Date()
        return floorSnapshot.parse({
          serverTime: now.getTime(),
          tables: rows.map((row) => {
            const play = row.sessions[0]
            const next = row.reservations[0]
            const reservation = next
              ? {
                  startsAt: next.startsAt.toISOString(),
                  endsAt: next.endsAt.toISOString(),
                }
              : null
            if (!play) return { ...row, reservation, play: null }
            const status =
              play.stoppedAt || expiredAt(play, now)
                ? 'Awaiting settlement'
                : play.pauses.some((p) => !p.endedAt)
                  ? 'Paused'
                  : 'Playing'
            const { activeMs, fee } = quote(play, now)
            return {
              ...row,
              reservation,
              play: {
                discountPercent: play.discountPercent,
                id: play.id,
                startedAt: play.startedAt.toISOString(),
                plannedEnd: play.plannedEnd?.toISOString() ?? null,
                walkIn: !play.reservation,
                hourly: play.hourly,
                status,
                items: play.items,
                activeMs,
                fee: play.finalFee === null ? fee : Number(play.finalFee),
              },
            }
          }),
        })
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }

  async execute(actorId: string, scope: Scope, cmd: FloorCommand) {
    try {
      await this.db.$transaction(async (tx) => {
        const role = await authorize(tx, actorId, scope)
        if (
          role === 'STAFF' ||
          (role === 'CASHIER' &&
            (cmd.action === 'add' || cmd.action === 'configure'))
        )
          throw new ForbiddenException()
        // Serialize short operator actions per branch, including both ends of a transfer.
        await tx.$queryRaw`SELECT id FROM "Branch" WHERE id=${scope.branchId} AND "businessId"=${scope.businessId} FOR UPDATE`
        const targetId = await this.apply(tx, scope, cmd)
        await tx.audit.create({
          data: {
            ...scope,
            actorId,
            targetId,
            action: 'FLOOR_' + cmd.action.toUpperCase(),
            reason: cmd.reason,
          },
        })
      })
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException()
      throw error
    }
    await this.events.changed(scope)
  }

  private async apply(
    tx: Prisma.TransactionClient,
    scope: Scope,
    cmd: FloorCommand,
  ) {
    if (cmd.action === 'add') {
      const { name, category, hourly } = cmd
      return (
        await tx.floorTable.create({
          data: { ...scope, name, category, hourly },
        })
      ).id
    }
    const table = await tx.floorTable.findFirst({
      where: { ...scope, id: cmd.tableId },
      include,
    })
    if (!table) throw new NotFoundException()
    if (table.version !== cmd.version) throw new ConflictException()
    const play = table.sessions[0]
    const where = { ...scope, id: table.id }
    const version = { increment: 1 }
    const now = new Date()
    if (cmd.action === 'configure') {
      if (
        cmd.maintenance &&
        (play ||
          (await tx.reservation.findFirst({
            where: {
              ...scope,
              tableId: table.id,
              cancelledAt: null,
              endsAt: { gt: now },
            },
          })))
      )
        throw new ConflictException()
      await tx.floorTable.update({
        where,
        data: { hourly: cmd.hourly, maintenance: cmd.maintenance, version },
      })
      return table.id
    }
    if (table.maintenance) throw new ConflictException()
    await tx.floorTable.update({ where, data: { version } })
    const held = (tableId: string) =>
      tx.reservation.findFirst({
        where: {
          ...scope,
          tableId,
          cancelledAt: null,
          startsAt: { lte: now },
          endsAt: { gt: now },
        },
      })
    // The reservation writer takes the same branch lock. Windows are half-open.
    const requireWindow = async (tableId: string, end: Date | null) => {
      const overlap = await tx.reservation.findFirst({
        where: {
          ...scope,
          tableId,
          cancelledAt: null,
          endsAt: { gt: now },
          ...(end ? { startsAt: { lt: end } } : {}),
        },
      })
      if (overlap) throw new ConflictException('Reservation conflict')
    }
    if (cmd.action === 'start') {
      if (play) throw new ConflictException()
      const booking = await held(table.id)
      if (
        booking?.id !== cmd.reservationId ||
        booking?.sessionId ||
        (booking && (cmd.customerId || cmd.minutes))
      )
        throw new ConflictException()
      const plannedEnd = cmd.minutes ? endAfter(now, cmd.minutes) : null
      if (!booking) await requireWindow(table.id, plannedEnd)
      const customerId = booking?.customerId ?? cmd.customerId
      const customer = customerId
        ? await tx.membership.findFirst({
            where: {
              businessId: scope.businessId,
              userId: customerId,
              role: 'CUSTOMER',
            },
          })
        : null
      if (customerId && !customer) throw new NotFoundException()
      const session = await tx.playSession.create({
        data: {
          ...scope,
          tableId: table.id,
          startedAt: now,
          plannedEnd,
          hourly: table.hourly,
          customerId,
          discountPercent: customer?.discountPercent ?? 0,
        },
      })
      if (booking)
        await tx.reservation.update({
          where: { ...scope, id: booking.id },
          data: { sessionId: session.id },
        })
      return session.id
    }
    if (
      !play ||
      play.id !== cmd.sessionId ||
      play.stoppedAt ||
      expiredAt(play, now)
    )
      throw new ConflictException()
    const pause = play.pauses.find((p) => !p.endedAt)
    const sessionWhere = { ...scope, id: play.id }
    if (cmd.action === 'extend') {
      if (play.reservation) throw new ConflictException()
      const plannedEnd = endAfter(play.plannedEnd ?? now, cmd.minutes)
      await requireWindow(table.id, plannedEnd)
      await tx.playSession.update({ where: sessionWhere, data: { plannedEnd } })
    } else if (cmd.action === 'transfer') {
      const to = await tx.floorTable.findFirst({
        where: { ...scope, id: cmd.destinationId },
        include,
      })
      if (!to) throw new NotFoundException()
      if (
        to.maintenance ||
        (play.reservation && (await held(to.id))) ||
        to.sessions.length ||
        to.version !== cmd.destinationVersion
      )
        throw new ConflictException()
      if (!play.reservation) await requireWindow(to.id, play.plannedEnd)
      await tx.floorTable.update({
        where: { ...scope, id: to.id },
        data: { version },
      })
      await tx.playSession.update({
        where: sessionWhere,
        data: { tableId: to.id, transferredAt: now },
      })
    } else if (cmd.action === 'pause') {
      if (pause) throw new ConflictException()
      await tx.playPause.create({
        data: { ...scope, sessionId: play.id, startedAt: now },
      })
    } else {
      if (!pause && cmd.action === 'resume') throw new ConflictException()
      if (pause)
        await tx.playPause.update({
          where: { ...scope, id: pause.id },
          data: { endedAt: now },
        })
      if (cmd.action === 'stop') {
        const { fee } = quote(play, now)
        await tx.playSession.update({
          where: sessionWhere,
          data: { stoppedAt: now, finalFee: BigInt(fee) },
        })
      }
    }
    return play.id
  }
}
