import { branchHours, requireHours } from '../branches/hours'
import { billingAllowed, subscriptionRequired } from '../subscriptions/access'
import {
  requireCapacity,
  rights,
  tableLimitReached,
} from '../platform/entitlements'
import {
  Inject,
  Injectable,
  ForbiddenException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common'
import { Prisma } from '@rackluno/database'
import {
  pricingRules,
  pricingSnapshot,
  tableHistory,
  floorSnapshot,
  type FloorCommand,
} from '@rackluno/shared'
import { quote, endAfter, expiredAt, startPricing } from '@rackluno/billing'
import { Database } from '../db'
import { authorize, type Scope } from './access'
import { FloorEvents } from './floor.events'

const include = {
  sessions: {
    where: { settledAt: null },
    include: {
      reservation: { select: { endsAt: true } },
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
        const permissions = await authorize(tx, actor, scope, 'snapshot')
        const manage = permissions.includes('TABLES')
        const business = await tx.business.findUniqueOrThrow({
          where: { id: scope.businessId },
          select: {
            pricing: true,
            catalogPlan: { select: { tableLimit: true } },
          },
        })
        const pricing = pricingRules.parse(business.pricing)
        const rows = await tx.floorTable.findMany({
          where: { ...scope, archived: false },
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
          operatingHours: await branchHours(tx, scope),
          serverTime: now.getTime(),
          tableLimitReached:
            manage &&
            (await tableLimitReached(
              tx,
              scope.businessId,
              business.catalogPlan?.tableLimit ?? null,
            )),
          categories: manage
            ? await tx.tableCategory.findMany({
                where: scope,
                orderBy: { name: 'asc' },
              })
            : [],
          archived: manage
            ? await tx.floorTable.findMany({
                where: { ...scope, archived: true },
                orderBy: { name: 'asc' },
              })
            : [],
          tables: rows.map((row) => {
            const play = row.sessions[0]
            const next = row.reservations[0]
            const reservation = next
              ? {
                  startsAt: next.startsAt.toISOString(),
                  endsAt: next.endsAt.toISOString(),
                }
              : null
            if (!play) return { ...row, pricing, reservation, play: null }
            const status =
              play.stoppedAt || expiredAt(play, now)
                ? 'Awaiting settlement'
                : play.pauses.some((p) => !p.endedAt)
                  ? 'Paused'
                  : 'Playing'
            const { activeMs, fee } = quote(play, now)
            return {
              ...row,
              pricing,
              reservation,
              play: {
                pricing: play.pricing,
                overtime: play.overtime,
                pauses: play.pauses.map((p) => ({
                  startedAt: p.startedAt.toISOString(),
                  endedAt: p.endedAt?.toISOString() ?? null,
                })),
                discountPercent: play.discountPercent,
                id: play.id,
                startedAt: play.startedAt.toISOString(),
                plannedEnd: play.plannedEnd?.toISOString() ?? null,
                walkIn: !play.reservation,
                reservedUntil: play.reservation?.endsAt.toISOString(),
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

  async history(actor: string, scope: Scope, tableId: string, page: number) {
    return this.db.$transaction(
      async (tx) => {
        const permissions = await authorize(tx, actor, scope, 'snapshot')
        if (!permissions.includes('TABLES')) throw new ForbiddenException()
        if (
          !(await tx.floorTable.findFirst({ where: { ...scope, id: tableId } }))
        )
          throw new NotFoundException()
        const rows = await tx.playSession.findMany({
          where: {
            ...scope,
            OR: [{ tableId }, { visits: { some: { ...scope, tableId } } }],
          },
          include: {
            pauses: { orderBy: { startedAt: 'asc' } },
            visits: {
              where: { ...scope, tableId },
              orderBy: { enteredAt: 'asc' },
            },
          },
          orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * 20,
          take: 21,
        })
        const now = new Date()
        return tableHistory.parse({
          more: rows.length > 20,
          sessions: rows.slice(0, 20).map((play) => {
            const end = play.stoppedAt ?? expiredAt(play, now)
            const visits: ReturnType<
              typeof tableHistory.parse
            >['sessions'][number]['visits'] = play.visits.map((v) => ({
              enteredAt: v.enteredAt.toISOString(),
              leftAt: v.leftAt.toISOString(),
              transferred: true,
            }))
            if (play.tableId === tableId)
              visits.push({
                enteredAt: (play.transferredAt ?? play.startedAt).toISOString(),
                leftAt: end?.toISOString() ?? null,
                transferred: false,
              })
            const { activeMs, fee } = quote(play, now)
            return {
              id: play.id,
              startedAt: play.startedAt.toISOString(),
              hourly: play.hourly,
              activeMs,
              fee: play.finalFee === null ? fee : Number(play.finalFee),
              visits,
              status: play.settledAt
                ? 'Settled'
                : end
                  ? 'Awaiting settlement'
                  : play.pauses.some((p) => !p.endedAt)
                    ? 'Paused'
                    : 'Playing',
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
        const permissions = await authorize(tx, actorId, scope)
        const sessionAction = [
          'start',
          'pause',
          'resume',
          'stop',
          'externalSettlement',
          'transfer',
          'extend',
        ].includes(cmd.action)
        if (!permissions.includes(sessionAction ? 'OPERATIONS' : 'TABLES'))
          throw new ForbiddenException()
        // Serialize short operator actions per branch, including both ends of a transfer.
        await tx.$queryRaw`SELECT id FROM "Branch" WHERE id=${scope.branchId} AND "businessId"=${scope.businessId} FOR UPDATE`
        if (cmd.action === 'add' || (cmd.action === 'archive' && !cmd.archived))
          await requireCapacity(tx, scope.businessId, 'table')
        else
          await tx.$queryRaw`SELECT id FROM "Business" WHERE id=${scope.businessId} FOR SHARE`
        if (
          !['stop', 'externalSettlement'].includes(cmd.action) &&
          !(await billingAllowed(tx, actorId, scope.businessId))
        )
          subscriptionRequired()
        const { features } = await rights(tx, scope.businessId)
        if (sessionAction && !features.includes('TIMERS'))
          throw new ForbiddenException()
        if (cmd.action === 'externalSettlement' && features.includes('POS'))
          throw new ForbiddenException()
        if (
          cmd.action === 'start' &&
          ((cmd.reservationId && !features.includes('RESERVATIONS')) ||
            (cmd.customerId && !features.includes('MEMBERSHIPS')))
        )
          throw new ForbiddenException()
        const targetId = await this.apply(
          tx,
          scope,
          cmd,
          features.includes('MEMBERSHIPS'),
        )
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
    if (cmd.action === 'add' || cmd.action === 'archive')
      await this.events.recheckBusiness(scope.businessId)
    else await this.events.changed(scope)
  }

  private async apply(
    tx: Prisma.TransactionClient,
    scope: Scope,
    cmd: FloorCommand,
    memberships: boolean,
  ) {
    if (cmd.action === 'category' || cmd.action === 'removeCategory') {
      const existing = cmd.action === 'category' ? cmd.existing : cmd
      if (!existing && cmd.action === 'category') {
        return (
          await tx.tableCategory.create({
            data: { ...scope, name: cmd.name, hourly: cmd.hourly },
          })
        ).id
      }
      if (!existing) throw new ConflictException()
      const row = await tx.tableCategory.findFirst({
        where: { ...scope, id: existing.id },
      })
      if (!row) throw new NotFoundException()
      if (row.version !== existing.version) throw new ConflictException()
      const assigned = { ...scope, category: row.name }
      if (cmd.action === 'removeCategory') {
        if (await tx.floorTable.count({ where: assigned }))
          throw new ConflictException()
        await tx.tableCategory.delete({ where: { ...scope, id: row.id } })
      } else {
        await tx.tableCategory.update({
          where: { ...scope, id: row.id },
          data: {
            name: cmd.name,
            hourly: cmd.hourly,
            version: { increment: 1 },
          },
        })
        if (row.name !== cmd.name)
          await tx.floorTable.updateMany({
            where: assigned,
            data: { category: cmd.name, version: { increment: 1 } },
          })
      }
      return row.id
    }
    if (cmd.action === 'add') {
      const { name, category, room } = cmd
      let preset = await tx.tableCategory.findFirst({
        where: { ...scope, name: category },
      })
      if (!preset) {
        if (!cmd.hourly) throw new ConflictException()
        preset = await tx.tableCategory.create({
          data: { ...scope, name: category, hourly: cmd.hourly },
        })
      }
      return (
        await tx.floorTable.create({
          data: {
            ...scope,
            name,
            category,
            room,
            hourly: cmd.hourly ?? preset.hourly,
          },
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
    if (cmd.action === 'archive') {
      if (
        table.archived === cmd.archived ||
        play ||
        (await tx.reservation.findFirst({
          where: {
            ...scope,
            tableId: table.id,
            cancelledAt: null,
            endsAt: { gt: now },
          },
        }))
      )
        throw new ConflictException()
      await tx.floorTable.update({
        where,
        data: { archived: cmd.archived, posX: null, posY: null, version },
      })
      return table.id
    }
    if (table.archived) throw new ConflictException()
    if (cmd.action === 'edit') {
      const { name, category, room, hourly } = cmd
      if (
        category !== table.category &&
        !(await tx.tableCategory.findFirst({
          where: { ...scope, name: category },
        }))
      )
        throw new ConflictException()
      await tx.floorTable.update({
        where,
        data: {
          name,
          category,
          hourly,
          room,
          version,
          ...(room !== table.room ? { posX: null, posY: null } : {}),
        },
      })
      return table.id
    }
    if (cmd.action === 'position') {
      const { posX, posY, rotation } = cmd
      if (
        await tx.floorTable.findFirst({
          where: {
            ...scope,
            room: table.room,
            archived: false,
            id: { not: table.id },
            posX: { gt: posX - 140, lt: posX + 140 },
            posY: { gt: posY - 140, lt: posY + 140 },
          },
        })
      )
        throw new ConflictException()
      await tx.floorTable.update({
        where,
        data: { posX, posY, rotation, version },
      })
      return table.id
    }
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
        (booking && (cmd.customerId || cmd.minutes || cmd.packageName))
      )
        throw new ConflictException()
      if (cmd.packageName && cmd.minutes)
        throw new ConflictException('Choose a package or a duration')
      const business = await tx.business.findUniqueOrThrow({
        where: { id: scope.businessId },
      })
      const rules = pricingRules.parse(business.pricing)
      if (
        cmd.packageName &&
        !rules.packages.some((p) => p.name === cmd.packageName)
      )
        throw new ConflictException('Package unavailable')
      const price = startPricing(
        rules,
        table.hourly,
        now,
        cmd.minutes,
        cmd.packageName,
      )
      if (!booking) {
        await requireHours(tx, scope, now, price.plannedEnd)
        await requireWindow(table.id, price.overtime ? null : price.plannedEnd)
      }
      const customerId = booking?.customerId ?? cmd.customerId
      const customer = customerId
        ? await tx.membership.findFirst({
            where: {
              businessId: scope.businessId,
              userId: customerId,
              active: true,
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
          ...price,
          customerId,
          discountPercent: memberships ? (customer?.discountPercent ?? 0) : 0,
        },
      })
      if (booking)
        await tx.reservation.update({
          where: { ...scope, id: booking.id },
          data: { sessionId: session.id },
        })
      return session.id
    }
    if (cmd.action === 'externalSettlement') {
      if (!play || play.id !== cmd.sessionId || play.items.length)
        throw new ConflictException()
      const stoppedAt = play.stoppedAt ?? expiredAt(play, now)
      if (!stoppedAt) throw new ConflictException()
      const { fee } = quote(play, now)
      await tx.playPause.updateMany({
        where: { ...scope, sessionId: play.id, endedAt: null },
        data: { endedAt: stoppedAt },
      })
      await tx.playSession.update({
        where: { ...scope, id: play.id },
        data: {
          stoppedAt,
          settledAt: now,
          finalFee: play.finalFee ?? BigInt(fee),
        },
      })
      return play.id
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
      const plannedEnd = endAfter(
        new Date(Math.max(play.plannedEnd?.getTime() ?? 0, now.getTime())),
        cmd.minutes,
      )
      await requireHours(tx, scope, now, plannedEnd)
      await requireWindow(table.id, play.overtime ? null : plannedEnd)
      const pricing = pricingSnapshot.parse(play.pricing)
      await tx.playSession.update({
        where: sessionWhere,
        data: {
          plannedEnd,
          pricing: {
            ...pricing,
            includedEnd: pricing.includedEnd ?? plannedEnd.toISOString(),
          },
        },
      })
    } else if (cmd.action === 'transfer') {
      const to = await tx.floorTable.findFirst({
        where: { ...scope, id: cmd.destinationId },
        include,
      })
      if (!to) throw new NotFoundException()
      if (
        to.archived ||
        to.maintenance ||
        (play.reservation && (await held(to.id))) ||
        to.sessions.length ||
        to.version !== cmd.destinationVersion
      )
        throw new ConflictException()
      if (play.reservation) {
        if (play.reservation.endsAt > now)
          await requireWindow(to.id, play.reservation.endsAt)
      } else await requireWindow(to.id, play.overtime ? null : play.plannedEnd)
      await tx.floorTable.update({
        where: { ...scope, id: to.id },
        data: { version },
      })
      await tx.tableVisit.create({
        data: {
          ...scope,
          tableId: table.id,
          sessionId: play.id,
          enteredAt: play.transferredAt ?? play.startedAt,
          leftAt: now,
        },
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
