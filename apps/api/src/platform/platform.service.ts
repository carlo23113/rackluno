import { nextMonthlyDate } from './renewal'
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { argon2id, hash } from 'argon2'
import { Prisma } from '@rackluno/database'
import { tenants, type PlatformCommand } from '@rackluno/shared'
import { Database } from '../db'

type Tx = Prisma.TransactionClient
async function authorize(tx: Tx, id: string) {
  const user = await tx.user.findUnique({
    where: { id },
    select: { platformOwner: true },
  })
  if (!user?.platformOwner) throw new ForbiddenException()
}

@Injectable()
export class PlatformService {
  constructor(@Inject(Database) private db: Database) {}
  async list(actor: string) {
    await authorize(this.db, actor)
    const rows = await this.db.business.findMany({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        name: true,
        subscriptionVersion: true,
        plan: true,
        nextBill: true,
        monthlyPrice: true,
        subscriptionStatus: true,
        _count: { select: { branches: true, members: true } },
        members: {
          where: { role: 'OWNER' },
          select: { user: { select: { email: true } } },
        },
        invoices: { orderBy: { issuedAt: 'desc' } },
        platformActions: {
          orderBy: { at: 'desc' },
          take: 10,
          include: { actor: { select: { email: true } } },
        },
      },
    })
    return tenants.parse(
      rows.map((row) => ({
        ...row,
        ...row._count,
        owners: row.members.map((m) => m.user.email),
        invoices: row.invoices.map((i) => ({
          ...i,
          paidAt: i.paidAt?.toISOString() ?? null,
        })),
        history: row.platformActions.map((a) => ({
          ...a,
          actor: a.actor.email,
          at: a.at.toISOString(),
        })),
      })),
    )
  }
  async execute(actorId: string, cmd: PlatformCommand) {
    await authorize(this.db, actorId)
    const passwordHash =
      cmd.action === 'CREATE'
        ? await hash(cmd.password, { type: argon2id })
        : undefined
    try {
      await this.db.$transaction(async (tx) => {
        await authorize(tx, actorId)
        const audit = async (businessId: string, action: string) =>
          tx.platformAudit.create({
            data: { businessId, actorId, action, reason: cmd.reason },
          })
        if (cmd.action === 'CREATE') {
          const business = await tx.business.create({
            data: {
              name: cmd.name,
              members: {
                create: {
                  role: 'OWNER',
                  user: {
                    create: { email: cmd.email, passwordHash: passwordHash! },
                  },
                },
              },
            },
          })
          await audit(business.id, 'Created tenant')
          return
        }
        const { businessId, subscriptionVersion } = cmd
        const updated = await tx.business.updateMany({
          where: { id: businessId, subscriptionVersion },
          data: { subscriptionVersion: { increment: 1 } },
        })
        if (!updated.count) throw new ConflictException()
        const where = { id: businessId }
        if (cmd.action === 'SUBSCRIBE') {
          const { plan, monthlyPrice, nextBill, subscriptionStatus } = cmd
          await tx.business.update({
            where,
            data: { plan, monthlyPrice, nextBill, subscriptionStatus },
          })
          await audit(
            businessId,
            [
              subscriptionStatus,
              plan,
              'PHP ' + (monthlyPrice / 100).toFixed(2),
              nextBill,
            ].join(' · '),
          )
          return
        }
        if (cmd.action === 'ISSUE') {
          const { plan, monthlyPrice, nextBill, subscriptionStatus } =
            await tx.business.findUniqueOrThrow({ where })
          if (
            !plan ||
            !monthlyPrice ||
            !nextBill ||
            subscriptionStatus !== 'ACTIVE'
          )
            throw new ConflictException()
          const invoice = await tx.subscriptionInvoice.create({
            data: { businessId, plan, amount: monthlyPrice, due: nextBill },
          })
          await audit(businessId, 'Issued invoice ' + invoice.id)
          return
        }
        const invoice = await tx.subscriptionInvoice.findFirst({
          where: { id: cmd.invoiceId, businessId },
        })
        if (!invoice) throw new NotFoundException()
        if (invoice.status !== 'OPEN') throw new ConflictException()
        const paid = cmd.action === 'PAY'
        await tx.subscriptionInvoice.update({
          where: { id: invoice.id, businessId },
          data: {
            status: paid ? 'PAID' : 'VOID',
            paidAt: paid ? new Date() : null,
          },
        })
        // Late payments must not advance a different billing period.
        if (paid) {
          const nextBill = nextMonthlyDate(invoice.due)
          if (nextBill.length !== 10) throw new ConflictException()
          await tx.business.updateMany({
            where: {
              id: businessId,
              subscriptionStatus: 'ACTIVE',
              nextBill: invoice.due,
            },
            data: { nextBill },
          })
        }
        await audit(
          businessId,
          (paid ? 'Recorded payment for ' : 'Voided invoice ') + invoice.id,
        )
      })
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2002'
      )
        throw new ConflictException()
      throw e
    }
  }
}
