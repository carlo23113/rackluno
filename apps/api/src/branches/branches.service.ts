import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { Prisma, type Role } from '@rackluno/database'
import { profile, staff, branch } from '@rackluno/shared'
import { Database } from '../db'
import { branchScope } from './access'

@Injectable()
export class BranchService {
  constructor(@Inject(Database) private db: Database) {}
  async me(id: string) {
    const user = await this.db.user.findUniqueOrThrow({
      where: { id },
      select: { email: true, memberships: { include: { business: true } } },
    })
    return profile.parse({
      email: user.email,
      memberships: user.memberships.map((m) => ({
        ...m,
        name: m.business.name,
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
      where: { businessId_userId: { businessId, userId } },
    })
    if (!member || (owner && member.role !== 'OWNER'))
      throw new ForbiddenException()
    return member.role
  }
  async list(userId: string, businessId: string) {
    const role = await this.membership(this.db, userId, businessId)
    return branch
      .array()
      .parse(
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
  async staff(userId: string, businessId: string) {
    await this.membership(this.db, userId, businessId, true)
    const rows = await this.db.membership.findMany({
      where: { businessId, role: { not: 'OWNER' } },
      include: { user: { select: { email: true } }, assignments: true },
      orderBy: { user: { email: 'asc' } },
    })
    return staff
      .array()
      .parse(
        rows.map((m) => ({
          ...m,
          email: m.user.email,
          branchIds: m.assignments.map((a) => a.branchId),
        })),
      )
  }
  async create(
    actorId: string,
    businessId: string,
    data: { name: string; reason: string },
  ) {
    try {
      return await this.db.$transaction(async (tx) => {
        await this.membership(tx, actorId, businessId, true)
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
  async assign(
    actorId: string,
    businessId: string,
    branchId: string,
    { userId, reason }: { userId: string; reason: string },
  ) {
    await this.db.$transaction(async (tx) => {
      await this.membership(tx, actorId, businessId, true)
      const target = await tx.membership.findFirst({
        where: { businessId, userId, role: { not: 'OWNER' } },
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
