import {
  Inject,
  Injectable,
  ForbiddenException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common'
import { Prisma } from '@rackluno/database'
import { floorSnapshot, type FloorCommand } from '@rackluno/shared'
import { quote } from '@rackluno/billing'
import { Database } from '../db'
import { authorize, type Scope } from './access'
import { FloorEvents } from './floor.events'

const include = {
  sessions: {
    where: { settledAt: null },
    include: {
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
          include,
          orderBy: { name: 'asc' },
        })
        const now = new Date()
        return floorSnapshot.parse({
          serverTime: now.getTime(),
          tables: rows.map((row) => {
            const play = row.sessions[0]
            if (!play) return { ...row, play: null }
            const status = play.stoppedAt
              ? 'Awaiting settlement'
              : play.pauses.some((p) => !p.endedAt)
                ? 'Paused'
                : 'Playing'
            const { activeMs, fee } = quote(play, now)
            return {
              ...row,
              play: {
                id: play.id,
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
      if (play && cmd.maintenance) throw new ConflictException()
      await tx.floorTable.update({
        where,
        data: { hourly: cmd.hourly, maintenance: cmd.maintenance, version },
      })
      return table.id
    }
    if (table.maintenance) throw new ConflictException()
    await tx.floorTable.update({ where, data: { version } })
    if (cmd.action === 'start') {
      if (play) throw new ConflictException()
      return (
        await tx.playSession.create({
          data: {
            ...scope,
            tableId: table.id,
            startedAt: now,
            hourly: table.hourly,
          },
        })
      ).id
    }
    if (!play || play.id !== cmd.sessionId || play.stoppedAt)
      throw new ConflictException()
    const pause = play.pauses.find((p) => !p.endedAt)
    const sessionWhere = { ...scope, id: play.id }
    if (cmd.action === 'transfer') {
      const to = await tx.floorTable.findFirst({
        where: { ...scope, id: cmd.destinationId },
        include,
      })
      if (!to) throw new NotFoundException()
      if (
        to.maintenance ||
        to.sessions.length ||
        to.version !== cmd.destinationVersion
      )
        throw new ConflictException()
      await tx.floorTable.update({
        where: { ...scope, id: to.id },
        data: { version },
      })
      await tx.playSession.update({
        where: sessionWhere,
        data: { tableId: to.id },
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
