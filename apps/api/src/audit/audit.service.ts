import { ForbiddenException, Inject, Injectable } from '@nestjs/common'
import {
  auditPage,
  effectivePermissions,
  type AuditQuery,
  type AuditPage,
} from '@rackluno/shared'
import { Database } from '../db'
import { branchScope } from '../branches/access'
import { authorizePlatform } from '../platform/access'
import { midnight } from '../reports/period'

const limit = 25
const orderBy = [{ at: 'desc' as const }, { id: 'desc' as const }]
const fields = { id: true, at: true, action: true, reason: true } as const
const email = { select: { email: true } } as const

// Treat underscores in action codes and other LIKE metacharacters literally.
function contains(value: string) {
  return {
    contains: value.replace(/[\\%_]/g, '\\$&'),
    mode: 'insensitive' as const,
  }
}
function filters(q: AuditQuery) {
  return {
    action: q.action ? contains(q.action) : undefined,
    at: {
      gte: q.from ? new Date(midnight(q.from)) : undefined,
      lt: q.to ? new Date(midnight(q.to) + 86400000) : undefined,
    },
    // Equal timestamps are common when a single transaction emits several events.
    OR: q.before
      ? [
          { at: { lt: new Date(q.before) } },
          { at: new Date(q.before), id: { lt: q.beforeId } },
        ]
      : undefined,
  }
}

function page(rows: AuditPage['events']) {
  return auditPage.parse({
    more: rows.length > limit,
    events: rows.slice(0, limit),
  })
}

@Injectable()
export class AuditService {
  constructor(@Inject(Database) private db: Database) {}

  business(userId: string, businessId: string, q: AuditQuery) {
    return this.db.$transaction(
      async (tx) => {
        const member = await tx.membership.findUnique({
          where: { businessId_userId: { businessId, userId }, active: true },
          select: { role: true, permissions: true, customPermissions: true },
        })
        if (!member || !effectivePermissions(member).includes('AUDIT'))
          throw new ForbiddenException()
        const owner = member.role === 'OWNER'
        let branchId: string | null | { in: string[] } | undefined
        if (q.scope === 'global') {
          if (!owner) throw new ForbiddenException()
          branchId = null
        } else if (!owner || q.scope) {
          const branches = await tx.branch.findMany({
            where: {
              ...branchScope(businessId, userId, member.role),
              id: q.scope,
            },
            select: { id: true },
          })
          if (!branches.length) throw new ForbiddenException()
          branchId = { in: branches.map((b) => b.id) }
        }
        const rows = await tx.audit.findMany({
          where: {
            businessId,
            branchId,
            ...filters(q),
            actor: q.actor ? { user: { email: contains(q.actor) } } : undefined,
            AND: q.search
              ? {
                  OR: [
                    { reason: contains(q.search) },
                    { targetId: contains(q.search) },
                    { id: contains(q.search) },
                  ],
                }
              : undefined,
          },
          orderBy,
          take: limit + 1,
          select: {
            ...fields,
            targetId: true,
            actor: { select: { user: email } },
            branch: { select: { name: true } },
          },
        })
        return page(
          rows.map(({ actor, branch, at, ...row }) => ({
            ...row,
            actor: actor.user.email,
            scope: branch?.name ?? 'Business-wide',
            at: at.toISOString(),
          })),
        )
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }

  platform(userId: string, q: AuditQuery) {
    return this.db.$transaction(
      async (tx) => {
        await authorizePlatform(tx, userId)
        const rows = await tx.platformAudit.findMany({
          where: {
            businessId: q.scope === 'global' ? null : q.scope,
            ...filters(q),
            actor: q.actor ? { email: contains(q.actor) } : undefined,
            AND: q.search
              ? {
                  OR: [
                    { reason: contains(q.search) },
                    { id: contains(q.search) },
                    { action: contains(q.search) },
                    { businessId: contains(q.search) },
                    { planId: contains(q.search) },
                  ],
                }
              : undefined,
          },
          orderBy,
          take: limit + 1,
          select: {
            ...fields,
            businessId: true,
            planId: true,
            actor: email,
            business: { select: { name: true } },
            catalogPlan: { select: { name: true } },
          },
        })
        return page(
          rows.map(
            ({
              actor,
              business,
              catalogPlan,
              at,
              businessId,
              planId,
              ...row
            }) => ({
              ...row,
              actor: actor.email,
              scope: business?.name ?? catalogPlan?.name ?? 'Platform-wide',
              targetId: planId ?? businessId,
              at: at.toISOString(),
            }),
          ),
        )
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
}
