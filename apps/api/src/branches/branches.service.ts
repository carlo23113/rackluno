import { openInvoices } from '../subscriptions/access'
import { evaluateAccess } from '../subscriptions/policy'
import { limits, requireCapacity } from '../platform/entitlements'
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  PreconditionFailedException,
} from '@nestjs/common'
import { Prisma, type Role } from '@rackluno/database'
import { hash, argon2id } from 'argon2'
import {
  directoryUser,
  storeSettings,
  type SaveStoreSettings,
  effectivePermissions,
  type AccountStatus,
  type UpdateAccess,
  profile,
  staff,
  branch,
  type CreateEmployee,
} from '@rackluno/shared'
import { FloorEvents } from '../floor/floor.events'
import { AuthService } from '../auth/auth.service'
import { Database } from '../db'
import { branchScope } from './access'

@Injectable()
export class BranchService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(AuthService) private auth: AuthService,
    @Inject(FloorEvents) private events: FloorEvents,
  ) {}
  async me(id: string) {
    const user = await this.db.user.findUniqueOrThrow({
      where: { id },
      select: {
        platformOwner: true,
        email: true,
        memberships: {
          where: { active: true },
          include: {
            business: {
              include: { catalogPlan: true, invoices: openInvoices },
            },
          },
        },
      },
    })
    return profile.parse({
      email: user.email,
      platformOwner: user.platformOwner,
      memberships: user.memberships.map((m) => ({
        ...m,
        permissions: effectivePermissions(m),
        name: m.business.name,
        entitlements: limits(m.business.catalogPlan),
        access: evaluateAccess(m.business, new Date()),
      })),
    })
  }
  private async membership(
    db: Prisma.TransactionClient,
    userId: string,
    businessId: string,
    owner = false,
  ): Promise<Role> {
    const member = await db.membership.findUnique({
      where: { active: true, businessId_userId: { businessId, userId } },
    })
    if (!member || (owner && member.role !== 'OWNER'))
      throw new ForbiddenException()
    return member.role
  }
  async settings(actorId: string, businessId: string) {
    await this.membership(this.db, actorId, businessId, true)
    const fields = {
      name: true,
      operatingHours: true,
      settingsVersion: true,
      address: true,
      phone: true,
      contactEmail: true,
      receiptFooter: true,
    } as const
    const { branches, ...business } = await this.db.business.findUniqueOrThrow({
      where: { id: businessId },
      select: {
        ...fields,
        branches: {
          select: { ...fields, id: true, openingHours: true },
          orderBy: { name: 'asc' },
        },
      },
    })
    return storeSettings.parse({ business, branches })
  }
  async saveSettings(
    actorId: string,
    businessId: string,
    command: SaveStoreSettings,
  ) {
    const { settingsVersion, operatingHours, ...values } = command.profile
    const data = {
      ...values,
      operatingHours: operatingHours === null ? Prisma.DbNull : operatingHours,
      settingsVersion: { increment: 1 },
    }
    try {
      await this.db.$transaction(async (tx) => {
        await this.membership(tx, actorId, businessId, true)
        const branchId = command.scope === 'branch' ? command.branchId : null
        if (
          branchId &&
          !(await tx.branch.findFirst({
            where: { businessId, id: branchId },
            select: { id: true },
          }))
        )
          throw new NotFoundException()
        const result = branchId
          ? await tx.branch.updateMany({
              where: { businessId, id: branchId, settingsVersion },
              data,
            })
          : await tx.business.updateMany({
              where: { id: businessId, settingsVersion },
              data,
            })
        if (!result.count) throw new PreconditionFailedException()
        await tx.audit.create({
          data: {
            actorId,
            businessId,
            branchId,
            targetId: branchId ?? businessId,
            action: branchId
              ? 'BRANCH_SETTINGS_CHANGED'
              : 'BUSINESS_SETTINGS_CHANGED',
            reason: command.reason,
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
    if (command.scope === 'branch')
      await this.events.changed({ businessId, branchId: command.branchId })
    else await this.events.recheckBusiness(businessId)
  }
  async list(userId: string, businessId: string) {
    const role = await this.membership(this.db, userId, businessId)
    return branch.array().parse(
      await this.db.branch.findMany({
        where: branchScope(businessId, userId, role),
        orderBy: { name: 'asc' },
      }),
    )
  }
  async read(userId: string, businessId: string, id: string) {
    const role = await this.membership(this.db, userId, businessId)
    const row = await this.db.branch.findFirst({
      where: { id, ...branchScope(businessId, userId, role) },
    })
    if (!row) throw new NotFoundException()
    return branch.parse(row)
  }
  async directory(userId: string, businessId: string, employeesOnly = false) {
    await this.membership(this.db, userId, businessId, true)
    const rows = await this.db.membership.findMany({
      where: {
        businessId,
        active: employeesOnly ? true : undefined,
        role: employeesOnly ? { notIn: ['OWNER', 'CUSTOMER'] } : undefined,
      },
      include: {
        user: {
          select: {
            email: true,
            platformOwner: true,
            _count: { select: { memberships: true } },
          },
        },
        assignments: true,
        ...(!employeesOnly && {
          shifts: {
            where: { businessId, closedAt: null },
            select: { branchId: true },
            orderBy: { openedAt: 'asc' as const },
          },
        }),
      },
      orderBy: { user: { email: 'asc' } },
    })
    return (employeesOnly ? staff : directoryUser).array().parse(
      rows.map((m) => ({
        ...m,
        permissions: effectivePermissions(m),
        email: m.user.email,
        canForceLogout:
          m.active &&
          m.role !== 'OWNER' &&
          !m.user.platformOwner &&
          m.user._count.memberships === 1,
        openShiftBranchIds: m.shifts?.map((s) => s.branchId) ?? [],
        branchIds: m.assignments.map((a) => a.branchId),
      })),
    )
  }
  async createEmployee(
    actorId: string,
    businessId: string,
    input: CreateEmployee,
  ) {
    await this.membership(this.db, actorId, businessId, true)
    const { branchId, email, role, reason } = input
    const passwordHash = await hash(input.password, { type: argon2id })
    try {
      return await this.db.$transaction(async (tx) => {
        await this.membership(tx, actorId, businessId, true)
        // Match the floor's branch-before-business lock order. Creating the
        // membership takes a business key lock before the assignment insert.
        const branches = await tx.$queryRaw<
          { id: string }[]
        >`SELECT id FROM "Branch" WHERE "businessId"=${businessId} AND id=${branchId} FOR KEY SHARE`
        if (!branches.length) throw new NotFoundException()
        const { id: userId } = await tx.user.create({
          data: {
            email,
            passwordHash,
            memberships: { create: { businessId, role } },
          },
          select: { id: true },
        })
        await tx.assignment.create({ data: { businessId, branchId, userId } })
        await tx.audit.create({
          data: {
            businessId,
            branchId,
            actorId,
            targetId: userId,
            action: 'CREATE_' + role,
            reason,
          },
        })
        return staff.parse({ userId, email, role, branchIds: [branchId] })
      })
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException()
      throw error
    }
  }
  async create(
    actorId: string,
    businessId: string,
    data: { name: string; reason: string },
  ) {
    try {
      return await this.db.$transaction(async (tx) => {
        await this.membership(tx, actorId, businessId, true)
        await requireCapacity(tx, businessId, 'branch')
        const row = await tx.branch.create({
          data: { businessId, name: data.name },
        })
        await tx.audit.create({
          data: {
            businessId,
            actorId,
            branchId: row.id,
            action: 'CREATE_BRANCH',
            reason: data.reason,
          },
        })
        return branch.parse(row)
      })
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException()
      throw error
    }
  }
  async forceLogout(
    actorId: string,
    businessId: string,
    userId: string,
    reason: string,
  ) {
    await this.auth.logoutAll(userId, async (tx) => {
      await this.membership(tx, actorId, businessId, true)
      // Sessions are account-wide. A tenant cannot end access at another business.
      const target = await tx.$queryRaw<{ id: string }[]>`
        SELECT u.id FROM "User" u JOIN "Membership" m ON m."userId" = u.id
        WHERE m."businessId" = ${businessId} AND u.id = ${userId}
          AND m.active AND m.role <> 'OWNER' AND NOT u."platformOwner"
        FOR UPDATE OF u, m`
      if (
        !target.length ||
        (await tx.membership.count({ where: { userId } })) !== 1
      )
        throw new NotFoundException()
      await tx.audit.create({
        data: {
          actorId,
          businessId,
          targetId: userId,
          reason,
          action: 'FORCE_LOGOUT',
        },
      })
    })
  }
  async changeStatus(
    actorId: string,
    businessId: string,
    input: AccountStatus,
  ) {
    const { userId, active, version, reason } = input
    await this.db.$transaction(async (tx) => {
      await this.membership(tx, actorId, businessId, true)
      // Serialize sign-ins and status changes across this user's businesses.
      const locked = await tx.$queryRaw<
        { id: string }[]
      >`SELECT u.id FROM "User" u JOIN "Membership" m ON m."userId"=u.id WHERE u.id=${userId} AND m."businessId"=${businessId} AND m.role <> 'OWNER' AND NOT u."platformOwner" FOR UPDATE OF u, m`
      if (!locked.length) throw new NotFoundException()
      const result = await tx.membership.updateMany({
        where: { businessId, userId, active: !active, accessVersion: version },
        data: { active, accessVersion: { increment: 1 } },
      })
      if (!result.count) throw new ConflictException()
      if (!active) {
        if (
          await tx.shift.findFirst({
            where: { businessId, userId, closedAt: null },
          })
        )
          throw new ConflictException('Close affected shifts first')
        if (!(await tx.membership.count({ where: { userId, active: true } }))) {
          await tx.user.update({
            where: { id: userId },
            data: { resetDigest: null, resetExpiresAt: null },
          })
          await tx.authSession.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
          })
        }
      }
      await tx.audit.create({
        data: {
          businessId,
          actorId,
          targetId: userId,
          reason,
          action: active ? 'ACCOUNT_ACTIVATED' : 'ACCOUNT_DEACTIVATED',
        },
      })
    })
    await this.events.recheckBusiness(businessId)
  }
  async updateAccess(actorId: string, businessId: string, input: UpdateAccess) {
    const { userId, role, permissions, version, branchIds, reason } = input
    const affected = await this.db.$transaction(async (tx) => {
      await this.membership(tx, actorId, businessId, true)
      await tx.$queryRaw`SELECT "userId" FROM "Membership" WHERE "businessId"=${businessId} AND "userId"=${userId} FOR UPDATE`
      const where = { active: true, businessId_userId: { businessId, userId } }
      const target = await tx.membership.findUnique({
        where,
        include: { assignments: true },
      })
      if (!target || target.role === 'OWNER' || target.role === 'CUSTOMER')
        throw new NotFoundException()
      if (target.accessVersion !== version) throw new ConflictException()
      if (
        (await tx.branch.count({
          where: { businessId, id: { in: branchIds } },
        })) !== branchIds.length
      )
        throw new NotFoundException()
      const allowed = permissions.includes('OPERATIONS') ? branchIds : []
      if (
        await tx.shift.findFirst({
          where: {
            businessId,
            userId,
            closedAt: null,
            branchId: { notIn: allowed },
          },
        })
      )
        throw new ConflictException('Close affected shifts first')
      const previous = target.assignments.map((a) => a.branchId)
      await tx.membership.update({
        where,
        data: {
          role,
          permissions,
          customPermissions: true,
          accessVersion: { increment: 1 },
        },
      })
      await tx.assignment.deleteMany({
        where: { businessId, userId, branchId: { notIn: branchIds } },
      })
      await tx.assignment.createMany({
        data: branchIds.map((branchId) => ({ businessId, userId, branchId })),
        skipDuplicates: true,
      })
      const affected = [...new Set([...previous, ...branchIds])]
      await tx.audit.create({
        data: {
          actorId,
          businessId,
          targetId: userId,
          action: 'ACCESS_' + role,
          reason,
        },
      })
      for (const branchId of affected) {
        if (previous.includes(branchId) === branchIds.includes(branchId))
          continue
        await tx.audit.create({
          data: {
            actorId,
            businessId,
            branchId,
            targetId: userId,
            action: branchIds.includes(branchId) ? 'ASSIGN' : 'REVOKE',
            reason,
          },
        })
      }
      return affected
    })
    await Promise.all(
      affected.map((branchId) => this.events.changed({ businessId, branchId })),
    )
  }
  async assign(
    actorId: string,
    businessId: string,
    branchId: string,
    { userId, reason }: { userId: string; reason: string },
  ) {
    await this.db.$transaction(async (tx) => {
      await this.membership(tx, actorId, businessId, true)
      await tx.$queryRaw`SELECT "userId" FROM "Membership" WHERE "businessId"=${businessId} AND "userId"=${userId} FOR UPDATE`
      const target = await tx.membership.findFirst({
        where: {
          active: true,
          businessId,
          userId,
          role: { notIn: ['OWNER', 'CUSTOMER'] },
        },
      })
      if (
        !target ||
        !(await tx.branch.findFirst({ where: { businessId, id: branchId } }))
      )
        throw new NotFoundException()
      const { count } = await tx.assignment.createMany({
        data: [{ businessId, userId, branchId }],
        skipDuplicates: true,
      })
      if (count)
        await tx.membership.update({
          where: { active: true, businessId_userId: { businessId, userId } },
          data: { accessVersion: { increment: 1 } },
        })
      if (count)
        await tx.audit.create({
          data: {
            businessId,
            actorId,
            branchId,
            action: 'ASSIGN',
            targetId: userId,
            reason,
          },
        })
    })
  }
}
