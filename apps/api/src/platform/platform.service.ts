import { invoiceHistory, summarizeInvoice } from '../subscriptions/proofs'
import { evaluateAccess } from '../subscriptions/policy'
import { localDate } from '../reports/period'
import { FloorEvents } from '../floor/floor.events'
import { checkTransition } from './entitlements'
import { nextMonthlyDate, nextYearlyDate } from './renewal'
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { argon2id, hash } from 'argon2'
import { Prisma } from '@rackluno/database'
import {
  catalogPlan,
  yearlyTotal,
  type SavePlan,
  tenants,
  type PlatformCommand,
} from '@rackluno/shared'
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
  constructor(
    @Inject(Database) private db: Database,
    @Inject(FloorEvents) private events: FloorEvents,
  ) {}
  async proof(actor: string, id: string) {
    await authorize(this.db, actor)
    const proof = await this.db.subscriptionPaymentProof.findUnique({
      where: { id },
      select: {
        screenshot: true,
        reference: true,
        submitter: { select: { user: { select: { email: true } } } },
      },
    })
    if (!proof) throw new NotFoundException()
    return {
      jpeg: Buffer.from(proof.screenshot).toString('base64'),
      reference: proof.reference,
      submittedBy: proof.submitter.user.email,
    }
  }
  async plans(actor: string) {
    await authorize(this.db, actor)
    return catalogPlan.array().parse(
      await this.db.plan.findMany({
        orderBy: [{ monthlyPrice: 'asc' }, { name: 'asc' }],
      }),
    )
  }
  async savePlan(actorId: string, { existing, reason, ...fields }: SavePlan) {
    try {
      const subscribers = await this.db.$transaction(async (tx) => {
        let businessIds: string[] = []
        await authorize(tx, actorId)
        const plan = existing
          ? await tx.plan.update({
              where: existing,
              data: { ...fields, version: { increment: 1 } },
            })
          : await tx.plan.create({ data: fields })
        if (existing) {
          const assigned = await tx.business.updateManyAndReturn({
            where: { planId: plan.id },
            data: {
              plan: plan.name,
              monthlyPrice: plan.monthlyPrice,
              subscriptionVersion: { increment: 1 },
            },
            select: { id: true },
          })
          businessIds = assigned.map((b) => b.id)
          await checkTransition(tx, businessIds, plan.features)
        }
        await tx.platformAudit.create({
          data: {
            actorId,
            planId: plan.id,
            reason,
            action:
              (existing ? 'UPDATE_PLAN ' : 'CREATE_PLAN ') +
              JSON.stringify(fields),
          },
        })
        return businessIds
      })
      await Promise.all(
        subscribers.map((id) => this.events.recheckBusiness(id)),
      )
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        ['P2002', 'P2025'].includes(e.code)
      )
        throw new ConflictException()
      throw e
    }
  }
  async list(actor: string) {
    await authorize(this.db, actor)
    const rows = await this.db.business.findMany({
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        name: true,
        subscriptionVersion: true,
        plan: true,
        planId: true,
        cycle: true,
        catalogPlan: true,
        nextBill: true,
        monthlyPrice: true,
        subscriptionStatus: true,
        graceDays: true,
        _count: { select: { branches: true, members: true } },
        members: {
          where: { role: 'OWNER' },
          select: { user: { select: { email: true } } },
        },
        invoices: invoiceHistory,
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
        access: evaluateAccess(row, new Date()),
        amount:
          row.cycle === 'YEARLY' && row.catalogPlan
            ? yearlyTotal(row.catalogPlan)
            : row.monthlyPrice,
        owners: row.members.map((m) => m.user.email),
        invoices: row.invoices.map(summarizeInvoice),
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
        if (cmd.action === 'SUBSCRIBE')
          await tx.$queryRaw`SELECT id FROM "Plan" WHERE id=${cmd.planId} FOR SHARE`
        // Lock an activation plan before the tenant, in the same order as plan edits.
        if (cmd.action === 'PAY' || cmd.action === 'APPROVE') {
          const pending = await tx.subscriptionInvoice.findFirst({
            where: { id: cmd.invoiceId, businessId, status: 'OPEN' },
            select: { requestedPlanId: true },
          })
          if (pending?.requestedPlanId)
            await tx.$queryRaw`SELECT id FROM "Plan" WHERE id=${pending.requestedPlanId} FOR SHARE`
        }
        const updated = await tx.business.updateMany({
          where: { id: businessId, subscriptionVersion },
          data: { subscriptionVersion: { increment: 1 } },
        })
        if (!updated.count) throw new ConflictException()
        const where = { id: businessId }
        if (cmd.action === 'SUBSCRIBE') {
          const { planId, cycle, nextBill, subscriptionStatus } = cmd
          if (
            await tx.subscriptionPaymentProof.findFirst({
              where: {
                businessId,
                status: 'PENDING',
                invoice: { requestedPlanId: { not: null } },
              },
              select: { id: true },
            })
          )
            throw new ConflictException('Review activation proof first')
          // A pending activation must never override a later platform decision.
          const stale = await tx.subscriptionInvoice.updateMany({
            where: {
              businessId,
              status: 'OPEN',
              requestedPlanId: { not: null },
            },
            data: { status: 'VOID' },
          })
          if (stale.count)
            await audit(
              businessId,
              'Voided pending activation on subscription change',
            )
          const selected = await tx.plan.findUnique({ where: { id: planId } })
          if (!selected || selected.version !== cmd.planVersion)
            throw new ConflictException()
          const { name: plan, monthlyPrice } = selected
          await checkTransition(tx, [businessId], selected.features)
          const amount =
            cycle === 'YEARLY' ? yearlyTotal(selected) : monthlyPrice
          await tx.business.update({
            where,
            data: {
              planId,
              graceDays: cmd.graceDays,
              cycle,
              plan,
              monthlyPrice,
              nextBill,
              subscriptionStatus,
            },
          })
          await audit(
            businessId,
            [
              subscriptionStatus,
              plan,
              cycle,
              'PHP ' + (amount / 100).toFixed(2),
              nextBill,
              cmd.graceDays === undefined
                ? 'Grace unchanged'
                : cmd.graceDays + ' grace days',
            ].join(' · '),
          )
          return
        }
        if (cmd.action === 'ISSUE') {
          const {
            plan,
            monthlyPrice,
            nextBill,
            subscriptionStatus,
            cycle,
            catalogPlan,
          } = await tx.business.findUniqueOrThrow({
            where,
            include: { catalogPlan: true },
          })
          const amount =
            cycle === 'YEARLY' && catalogPlan
              ? yearlyTotal(catalogPlan)
              : monthlyPrice
          if (!plan || !amount || !nextBill || subscriptionStatus !== 'ACTIVE')
            throw new ConflictException()
          const invoice = await tx.subscriptionInvoice.create({
            data: { businessId, plan, cycle, amount, due: nextBill },
          })
          await audit(businessId, 'Issued invoice ' + invoice.id)
          return
        }
        const invoice = await tx.subscriptionInvoice.findFirst({
          where: { id: cmd.invoiceId, businessId },
        })
        if (!invoice) throw new NotFoundException()
        if (invoice.status !== 'OPEN') throw new ConflictException()
        const proof = await tx.subscriptionPaymentProof.findFirst({
          where: { businessId, invoiceId: invoice.id, status: 'PENDING' },
          select: { id: true, submittedBy: true },
        })
        if (cmd.action === 'APPROVE' || cmd.action === 'REJECT') {
          if (!proof || proof.id !== cmd.proofId) throw new ConflictException()
          if (proof.submittedBy === actorId) throw new ForbiddenException()
          const rejected = cmd.action === 'REJECT'
          await tx.subscriptionPaymentProof.update({
            where: { id: proof.id },
            data: {
              status: rejected ? 'REJECTED' : 'APPROVED',
              reviewedBy: actorId,
              reviewedAt: new Date(),
              rejection: rejected ? cmd.reason : null,
            },
            select: { id: true },
          })
          await audit(
            businessId,
            (rejected ? 'Rejected' : 'Approved') + ' proof ' + proof.id,
          )
          if (rejected) return
        } else if (proof)
          throw new ConflictException('Review payment proof first')
        const paid = cmd.action === 'PAY' || cmd.action === 'APPROVE'
        await tx.subscriptionInvoice.update({
          where: { id: invoice.id, businessId },
          data: {
            status: paid ? 'PAID' : 'VOID',
            paidAt: paid ? new Date() : null,
          },
        })
        // Only a platform-confirmed payment can activate an owner request.
        // Outstanding requests never confer access on their own.
        if (paid) {
          const today = localDate(Date.now())
          const anchor = invoice.due < today ? today : invoice.due
          const nextBill =
            invoice.cycle === 'YEARLY'
              ? nextYearlyDate(anchor)
              : nextMonthlyDate(anchor)
          if (nextBill.length !== 10) throw new ConflictException()
          if (invoice.requestedPlanId) {
            const plan = await tx.plan.findUniqueOrThrow({
              where: { id: invoice.requestedPlanId },
            })
            const tenant = await tx.business.findUniqueOrThrow({ where })
            if (
              plan.version !== invoice.requestedPlanVersion ||
              tenant.subscriptionStatus === 'PAUSED' ||
              (tenant.subscriptionStatus === 'ACTIVE' && tenant.planId)
            )
              throw new ConflictException(
                'Void the stale request and request a new invoice',
              )
            await checkTransition(tx, [businessId], plan.features)
            await tx.business.update({
              where,
              data: {
                subscriptionStatus: 'ACTIVE',
                nextBill,
                planId: plan.id,
                plan: plan.name,
                monthlyPrice: plan.monthlyPrice,
                cycle: invoice.cycle,
              },
            })
          } else
            await tx.business.updateMany({
              where: {
                id: businessId,
                subscriptionStatus: 'ACTIVE',
                nextBill: invoice.due,
                cycle: invoice.cycle,
              },
              data: { nextBill },
            })
        }
        await audit(
          businessId,
          (paid ? 'Recorded payment for ' : 'Voided invoice ') + invoice.id,
        )
      })
      if (cmd.action !== 'CREATE')
        await this.events.recheckBusiness(cmd.businessId)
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
