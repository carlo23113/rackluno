import { branchHours, requireHours } from '../branches/hours'
import { requireFeature, rights } from '../platform/entitlements'
import { effectivePermissions } from '@rackluno/shared'
import { pricingRules } from '@rackluno/shared'
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { Prisma, type Role } from '@rackluno/database'
import {
  availabilityResult,
  type AvailabilityQuery,
  type AvailabilityResult,
  calendarDay,
  bookingList,
  type BookingCommand,
} from '@rackluno/shared'
import { hash, argon2id } from 'argon2'
import { Database } from '../db'
import { branchScope } from '../branches/access'
import { FloorEvents } from '../floor/floor.events'
import type { Scope } from '../floor/access'
type Tx = Prisma.TransactionClient

async function access(tx: Tx, userId: string, { businessId, branchId }: Scope) {
  const member = await tx.membership.findUnique({
    where: { active: true, businessId_userId: { businessId, userId } },
  })
  if (
    !member ||
    (member.role !== 'CUSTOMER' &&
      !effectivePermissions(member).includes('OPERATIONS')) ||
    !(await tx.branch.findFirst({
      where: { id: branchId, ...branchScope(businessId, userId, member.role) },
    }))
  )
    throw new ForbiddenException()
  return member.role
}

// Both preview and locked confirmation evaluate the full half-open interval.
// A transferred check-in holds the destination for the remaining booked time.
async function checkTables(
  tx: Tx,
  scope: Scope,
  startsAt: Date,
  endsAt: Date,
  id?: string,
) {
  const tables = await tx.floorTable.findMany({
    where: { ...scope, archived: false, id },
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      maintenance: true,
      reservations: {
        where: {
          ...scope,
          cancelledAt: null,
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
        },
        orderBy: { startsAt: 'asc' },
        take: 1,
        select: { startsAt: true, endsAt: true },
      },
      sessions: {
        where: { ...scope, settledAt: null, stoppedAt: null },
        take: 1,
        select: {
          plannedEnd: true,
          overtime: true,
          transferredAt: true,
          reservation: { select: { endsAt: true } },
        },
      },
    },
  })
  return tables.map(({ id, name, maintenance, sessions, reservations }) => {
    let conflict: AvailabilityResult['conflict'] = null
    const booking = reservations[0]
    const play = sessions[0]
    if (maintenance) conflict = { kind: 'maintenance' }
    else if (booking)
      conflict = {
        kind: 'reservation',
        startsAt: booking.startsAt.toISOString(),
        endsAt: booking.endsAt.toISOString(),
      }
    else if (play?.reservation) {
      if (play.transferredAt && play.reservation.endsAt > startsAt)
        conflict = {
          kind: 'reservation',
          startsAt: play.transferredAt.toISOString(),
          endsAt: play.reservation.endsAt.toISOString(),
        }
    } else if (
      play &&
      (play.overtime || !play.plannedEnd || play.plannedEnd > startsAt)
    ) {
      conflict = {
        kind: 'walkIn',
        endsAt: play.overtime ? null : (play.plannedEnd?.toISOString() ?? null),
      }
    }
    return { id, name, conflict }
  })
}

@Injectable()
export class BookingsService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(FloorEvents) private events: FloorEvents,
  ) {}
  async availability(actor: string, scope: Scope, query: AvailabilityQuery) {
    return this.db.$transaction(
      async (tx) => {
        await access(tx, actor, scope)
        await requireFeature(tx, scope.businessId, 'RESERVATIONS')
        const from = new Date(query.startsAt),
          to = new Date(query.endsAt)
        if (from.getTime() <= Date.now()) throw new BadRequestException()
        await requireHours(tx, scope, from, to)
        const tables = await checkTables(tx, scope, from, to)
        const selected = tables.find((t) => t.id === query.tableId)
        if (!selected) throw new NotFoundException()
        return availabilityResult.parse({
          conflict: selected.conflict,
          alternatives: selected.conflict
            ? tables
                .filter((t) => !t.conflict)
                .slice(0, 3)
                .map(({ id, name }) => ({ id, name }))
            : [],
        })
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
  async calendar(actor: string, scope: Scope, date: string) {
    const start = new Date(date + 'T00:00:00+08:00')
    const end = new Date(start.getTime() + 86400000)
    return this.db.$transaction(
      async (tx) => {
        const operator = (await access(tx, actor, scope)) !== 'CUSTOMER'
        await requireFeature(tx, scope.businessId, 'RESERVATIONS')
        const tables = await tx.floorTable.findMany({
          where: { ...scope, archived: false },
          orderBy: { name: 'asc' },
          select: {
            id: true,
            name: true,
            category: true,
            maintenance: true,
            sessions: {
              where: { settledAt: null },
              select: {
                id: true,
                startedAt: true,
                transferredAt: true,
                plannedEnd: true,
                overtime: true,
                stoppedAt: true,
                reservation: { select: { tableId: true, endsAt: true } },
              },
              take: 1,
            },
            reservations: {
              where: {
                ...scope,
                cancelledAt: null,
                startsAt: { lt: end },
                endsAt: { gt: start },
              },
              orderBy: { startsAt: 'asc' },
              select: { startsAt: true, endsAt: true, sessionId: true },
            },
          },
        })
        return calendarDay.parse({
          operatingHours: await branchHours(tx, scope),
          serverTime: Date.now(),
          tables: tables.map(({ sessions, reservations, ...table }) => {
            const play = sessions[0]
            const since = play?.transferredAt ?? play?.startedAt
            if (
              play?.reservation &&
              play.reservation.tableId !== table.id &&
              play.transferredAt &&
              !play.stoppedAt &&
              play.transferredAt < end &&
              play.reservation.endsAt > start &&
              play.reservation.endsAt > play.transferredAt
            ) {
              reservations.unshift({
                startsAt: play.transferredAt,
                endsAt: play.reservation.endsAt,
                sessionId: play.id,
              })
              reservations.sort(
                (a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
              )
            }
            const walkIn =
              play &&
              since &&
              !play.reservation &&
              !play.stoppedAt &&
              since < end &&
              (play.overtime || !play.plannedEnd || play.plannedEnd > start)
            return {
              ...(walkIn
                ? {
                    walkIn: {
                      startsAt: since.toISOString(),
                      endsAt: play.overtime
                        ? null
                        : (play.plannedEnd?.toISOString() ?? null),
                    },
                  }
                : {}),
              ...table,
              ...(operator ? { occupied: sessions.length > 0 } : {}),
              reservations: reservations.map((r) => ({
                startsAt: r.startsAt.toISOString(),
                endsAt: r.endsAt.toISOString(),
                ...(operator ? { checkedIn: !!r.sessionId } : {}),
              })),
            }
          }),
        })
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
  async read(actor: string, scope: Scope) {
    return this.db.$transaction(
      async (tx) => {
        const role = await access(tx, actor, scope)
        const { features } = await rights(tx, scope.businessId)
        if (
          !features.includes('RESERVATIONS') &&
          (!features.includes('MEMBERSHIPS') || role === 'CUSTOMER')
        )
          throw new ForbiddenException()
        const userId = role === 'CUSTOMER' ? actor : undefined
        const members = await tx.membership.findMany({
          where: {
            active: true,
            businessId: scope.businessId,
            role: 'CUSTOMER',
            userId,
          },
          select: {
            userId: true,
            discountPercent: true,
            user: { select: { email: true } },
          },
          orderBy: { user: { email: 'asc' } },
        })
        const tables = await tx.floorTable.findMany({
          where: { ...scope, archived: false },
          orderBy: { name: 'asc' },
          select: {
            id: true,
            name: true,
            version: true,
            hourly: true,

            maintenance: true,
            _count: { select: { sessions: { where: { settledAt: null } } } },
          },
        })
        const now = new Date()
        const reservations = await tx.reservation.findMany({
          where: {
            ...scope,
            customerId: userId,
            endsAt: { gt: now },
            cancelledAt: null,
          },
          orderBy: { startsAt: 'asc' },
        })
        const business = await tx.business.findUniqueOrThrow({
          where: { id: scope.businessId },
        })
        return bookingList.parse({
          operatingHours: await branchHours(tx, scope),
          serverTime: now.getTime(),
          customers: members.map((m) => ({
            ...m,
            discountPercent: features.includes('MEMBERSHIPS')
              ? m.discountPercent
              : 0,
            email: m.user.email,
          })),
          tables: tables.map((t) => ({
            id: t.id,
            name: t.name,
            maintenance: t.maintenance,
            ...(role === 'CUSTOMER'
              ? {}
              : {
                  version: t.version,
                  hourly: t.hourly,
                  pricing: pricingRules.parse(business.pricing),
                  occupied: t._count.sessions > 0,
                }),
          })),
          reservations: reservations.map((r) => ({
            ...r,
            startsAt: r.startsAt.toISOString(),
            endsAt: r.endsAt.toISOString(),
            checkedIn: !!r.sessionId,
          })),
        })
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
  async execute(actorId: string, scope: Scope, cmd: BookingCommand) {
    let passwordHash: string | undefined
    if (cmd.action === 'enroll') {
      if ((await access(this.db, actorId, scope)) !== 'OWNER')
        throw new ForbiddenException()
      passwordHash = await hash(cmd.password, { type: argon2id })
    }
    try {
      await this.db.$transaction(async (tx) => {
        const role = await access(tx, actorId, scope)
        await tx.$queryRaw`SELECT id FROM "Branch" WHERE id=${scope.branchId} AND "businessId"=${scope.businessId} FOR UPDATE`
        await tx.$queryRaw`SELECT id FROM "Business" WHERE id=${scope.businessId} FOR SHARE`
        const { features } = await rights(tx, scope.businessId)
        if (
          cmd.action === 'discount' ||
          (cmd.action === 'enroll' && cmd.discountPercent !== 0)
        ) {
          if (!features.includes('MEMBERSHIPS')) throw new ForbiddenException()
        } else if (
          !features.includes('RESERVATIONS') &&
          !(cmd.action === 'enroll' && features.includes('MEMBERSHIPS'))
        )
          throw new ForbiddenException()
        const targetId = await this.apply(
          tx,
          actorId,
          scope,
          role,
          cmd,
          passwordHash,
        )
        await tx.audit.create({
          data: {
            ...scope,
            actorId,
            targetId,
            action: 'BOOKING_' + cmd.action.toUpperCase(),
            reason: cmd.action === 'reserve' ? 'Reserve table' : cmd.reason,
          },
        })
      })
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new ConflictException()
      throw e
    }
    await this.events.changed(scope)
  }
  private async apply(
    tx: Tx,
    actor: string,
    scope: Scope,
    role: Role,
    cmd: BookingCommand,
    passwordHash?: string,
  ) {
    const { businessId } = scope
    const now = new Date()
    if (cmd.action === 'enroll') {
      if (role !== 'OWNER' || !passwordHash) throw new ForbiddenException()
      const user = await tx.user.create({
        data: {
          email: cmd.email,
          passwordHash,
          memberships: {
            create: {
              businessId,
              role: 'CUSTOMER',
              discountPercent: cmd.discountPercent,
            },
          },
        },
      })
      return user.id
    }
    if (cmd.action === 'discount') {
      if (role !== 'OWNER') throw new ForbiddenException()
      const updated = await tx.membership.updateMany({
        where: {
          active: true,
          businessId,
          userId: cmd.customerId,
          role: 'CUSTOMER',
        },
        data: { discountPercent: cmd.discountPercent },
      })
      if (!updated.count) throw new NotFoundException()
      return cmd.customerId
    }
    if (cmd.action === 'cancel') {
      const row = await tx.reservation.findFirst({
        where: {
          ...scope,
          id: cmd.reservationId,
          customerId: role === 'CUSTOMER' ? actor : undefined,
        },
      })
      if (!row) throw new NotFoundException()
      if (row.cancelledAt || row.sessionId || row.endsAt <= now)
        throw new ConflictException()
      await tx.reservation.update({
        where: { ...scope, id: row.id },
        data: { cancelledAt: now },
      })
      return row.id
    }
    if (role === 'CUSTOMER' && cmd.customerId && cmd.customerId !== actor)
      throw new ForbiddenException()
    const customerId = role === 'CUSTOMER' ? actor : cmd.customerId
    const startsAt = new Date(cmd.startsAt),
      endsAt = new Date(cmd.endsAt)
    if (!customerId || startsAt <= now || endsAt <= startsAt)
      throw new BadRequestException()
    const customer = await tx.membership.findFirst({
      where: { active: true, businessId, userId: customerId, role: 'CUSTOMER' },
    })
    if (!customer) throw new NotFoundException()
    const [table] = await checkTables(tx, scope, startsAt, endsAt, cmd.tableId)
    if (!table) throw new NotFoundException()
    await requireHours(tx, scope, startsAt, endsAt)
    if (table.conflict)
      throw new ConflictException('Table unavailable for the requested time')
    const target = { ...scope, tableId: table.id }
    return (
      await tx.reservation.create({
        data: { ...target, customerId, startsAt, endsAt },
      })
    ).id
  }
}
