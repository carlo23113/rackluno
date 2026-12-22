import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common'
import { businessPricing, type SaveBusinessPricing } from '@rackluno/shared'
import type { Prisma } from '@rackluno/database'
import { Database } from '../db'
import { FloorEvents } from '../floor/floor.events'

@Injectable()
export class PricingService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(FloorEvents) private events: FloorEvents,
  ) {}
  private async authorize(
    tx: Prisma.TransactionClient,
    actorId: string,
    businessId: string,
  ) {
    const member = await tx.membership.findUnique({
      where: {
        active: true,
        businessId_userId: { businessId, userId: actorId },
      },
    })
    if (member?.role !== 'OWNER') throw new ForbiddenException()
  }
  async read(actorId: string, businessId: string) {
    return this.db.$transaction(
      async (tx) => {
        await this.authorize(tx, actorId, businessId)
        const business = await tx.business.findUniqueOrThrow({
          where: { id: businessId },
        })
        return businessPricing.parse({
          version: business.pricingVersion,
          pricing: business.pricing,
        })
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
  async save(
    actorId: string,
    businessId: string,
    command: SaveBusinessPricing,
  ) {
    const branches = await this.db.$transaction(async (tx) => {
      await this.authorize(tx, actorId, businessId)
      await tx.$queryRaw`SELECT id FROM "Business" WHERE id=${businessId} FOR UPDATE`
      const result = await tx.business.updateMany({
        where: { id: businessId, pricingVersion: command.version },
        data: { pricing: command.pricing, pricingVersion: { increment: 1 } },
      })
      if (!result.count)
        throw new ConflictException(
          'Billing rules changed. Reload before saving.',
        )
      await tx.floorTable.updateMany({
        where: { businessId },
        data: { version: { increment: 1 } },
      })
      await tx.audit.create({
        data: {
          businessId,
          actorId,
          action: 'BILLING_RULES_CHANGED',
          targetId: businessId,
          reason: command.reason,
        },
      })
      return tx.branch.findMany({ where: { businessId }, select: { id: true } })
    })
    await Promise.all(
      branches.map((branch) =>
        this.events.changed({ businessId, branchId: branch.id }),
      ),
    )
  }
}
