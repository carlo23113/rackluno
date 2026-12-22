import { closingTime, operatingHours } from '@rackluno/shared'
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { activeDuration, expiredAt } from '@rackluno/billing'
import {
  displaySettings,
  displaySnapshot,
  id,
  type DisplayCommand,
  type DisplayTable,
} from '@rackluno/shared'
import { Database } from '../db'
import type { Scope } from '../floor/access'
import { requireFeature } from '../platform/entitlements'
import { openInvoices } from '../subscriptions/access'
import { evaluateAccess } from '../subscriptions/policy'

@Injectable()
export class DisplayService {
  constructor(@Inject(Database) private db: Database) {}

  settings(actorId: string, scope: Scope, command?: DisplayCommand) {
    return this.db.$transaction(async (tx) => {
      const { businessId, branchId } = scope
      const member = await tx.membership.findUnique({
        where: {
          active: true,
          businessId_userId: { businessId, userId: actorId },
        },
        select: { role: true },
      })
      if (member?.role !== 'OWNER') throw new ForbiddenException()
      if (command)
        await tx.$queryRaw`SELECT id FROM "Branch" WHERE id=${branchId} AND "businessId"=${businessId} FOR UPDATE`
      const branch = await tx.branch.findFirst({
        where: { businessId, id: branchId },
        select: { display: { select: { key: true } } },
      })
      if (!branch) throw new NotFoundException()
      const key = branch.display?.key ?? null
      if (!command) return displaySettings.parse({ key })
      if (command.key !== key) throw new ConflictException()
      const where = { businessId_branchId: scope }
      let next: string | null = null
      if (command.action === 'disable') {
        await tx.publicDisplay.delete({ where })
      } else {
        await requireFeature(tx, businessId, 'TIMERS')
        next = randomUUID()
        await tx.publicDisplay.upsert({
          where,
          create: { ...scope, key: next },
          update: { key: next },
        })
      }
      await tx.audit.create({
        data: {
          ...scope,
          actorId,
          targetId: branchId,
          action: 'DISPLAY_' + command.action.toUpperCase(),
          reason:
            'Branch owner selected ' +
            command.action +
            ' for the public table display',
        },
      })
      return displaySettings.parse({ key: next })
    })
  }

  snapshot(key?: string) {
    if (!id.safeParse(key).success) throw new NotFoundException()
    return this.db.$transaction(
      async (tx) => {
        const link = await tx.publicDisplay.findUnique({
          where: { key },
          select: {
            businessId: true,
            branchId: true,
            branch: {
              select: {
                name: true,
                operatingHours: true,
                business: {
                  select: {
                    operatingHours: true,
                    name: true,
                    subscriptionStatus: true,
                    planId: true,
                    nextBill: true,
                    graceDays: true,
                    invoices: openInvoices,
                    catalogPlan: { select: { features: true } },
                  },
                },
              },
            },
          },
        })
        if (!link) throw new NotFoundException()
        const now = new Date()
        const business = link.branch.business
        if (
          !evaluateAccess(business, now).allowed ||
          !business.catalogPlan?.features.includes('TIMERS')
        )
          throw new NotFoundException()
        // Select only fields needed by the public board. Staff snapshots contain private data.
        const rows = await tx.floorTable.findMany({
          where: {
            businessId: link.businessId,
            branchId: link.branchId,
            archived: false,
          },
          orderBy: [{ room: 'asc' }, { name: 'asc' }],
          select: {
            name: true,
            room: true,
            maintenance: true,
            reservations: {
              where: {
                cancelledAt: null,
                startsAt: { lte: now },
                endsAt: { gt: now },
              },
              take: 1,
              select: { endsAt: true },
            },
            sessions: {
              where: { settledAt: null },
              take: 1,
              select: {
                startedAt: true,
                stoppedAt: true,
                plannedEnd: true,
                overtime: true,
                pauses: {
                  orderBy: [{ startedAt: 'asc' }, { endedAt: 'asc' }],
                  select: { startedAt: true, endedAt: true },
                },
              },
            },
          },
        })
        const hours = operatingHours
          .nullable()
          .parse(link.branch.operatingHours ?? business.operatingHours)
        const closed = closingTime(hours, now.getTime()) === null
        const tables = rows.map(
          ({
            name,
            room,
            maintenance,
            reservations,
            sessions,
          }): DisplayTable => {
            const play = sessions[0]
            if (!play || maintenance)
              return {
                name,
                room,
                status: maintenance
                  ? 'Maintenance'
                  : reservations.length
                    ? 'Reserved'
                    : closed
                      ? 'Closed'
                      : 'Available',
                activeMs: null,
                endsAt: null,
                overtime: false,
              }
            const finished = play.stoppedAt || expiredAt(play, now)
            return {
              name,
              room,
              status: finished
                ? 'Finishing'
                : play.pauses.some((p) => !p.endedAt)
                  ? 'Paused'
                  : 'Playing',
              activeMs: activeDuration(play, now),
              endsAt: finished ? null : (play.plannedEnd?.getTime() ?? null),
              overtime: play.overtime,
            }
          },
        )
        return displaySnapshot.parse({
          business: business.name,
          branch: link.branch.name,
          serverTime: now.getTime(),
          tables,
        })
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
}
