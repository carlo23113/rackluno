import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common'
import { Prisma } from '@rackluno/database'
import { proofSize, type ProofFields } from '@rackluno/shared'
import sharp from 'sharp'

export const invoiceHistory = {
  orderBy: { issuedAt: 'desc' },
  include: {
    proofs: {
      take: 1,
      orderBy: { submittedAt: 'desc' },
      select: {
        id: true,
        status: true,
        method: true,
        submittedAt: true,
        reviewedAt: true,
        rejection: true,
      },
    },
  },
} satisfies Prisma.SubscriptionInvoiceFindManyArgs

export function summarizeInvoice(
  invoice: Prisma.SubscriptionInvoiceGetPayload<typeof invoiceHistory>,
) {
  const { proofs, ...bill } = invoice
  const proof = proofs[0]
  return {
    ...bill,
    paidAt: bill.paidAt?.toISOString() ?? null,
    proof: proof
      ? {
          ...proof,
          submittedAt: proof.submittedAt.toISOString(),
          reviewedAt: proof.reviewedAt?.toISOString() ?? null,
        }
      : null,
  }
}

export type Screenshot = { buffer: Buffer; mimetype: string }
async function normalize(file?: Screenshot) {
  if (!file?.buffer.length || file.buffer.length > proofSize)
    throw new BadRequestException()
  try {
    const decoder = sharp(file.buffer, {
      limitInputPixels: 16000000,
      failOn: 'warning',
    })
    const { format, pages } = await decoder.metadata()
    if (
      !['jpeg', 'png', 'webp'].includes(format) ||
      file.mimetype !== 'image/' + format ||
      (pages ?? 1) !== 1
    )
      throw new Error()
    const image = await decoder
      .rotate()
      .resize({
        width: 2560,
        height: 2560,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .flatten({ background: '#fff' })
      .jpeg({ quality: 90 })
      .toBuffer()
    if (image.length > proofSize) throw new Error()
    return new Uint8Array(image)
  } catch {
    throw new BadRequestException('Invalid screenshot')
  }
}

export async function submitProof(
  db: Prisma.TransactionClient,
  businessId: string,
  invoiceId: string,
  userId: string,
  fields: ProofFields,
  screenshot: Uint8Array<ArrayBuffer>,
) {
  const member = await db.membership.findUnique({
    where: { active: true, businessId_userId: { businessId, userId } },
  })
  if (member?.role !== 'OWNER') throw new ForbiddenException()
  const updated = await db.business.updateMany({
    where: { id: businessId, subscriptionVersion: fields.subscriptionVersion },
    data: { subscriptionVersion: { increment: 1 } },
  })
  if (!updated.count) throw new ConflictException()
  const bill = await db.subscriptionInvoice.findFirst({
    where: { id: invoiceId, businessId, status: 'OPEN' },
  })
  if (!bill) throw new ConflictException()
  const proof = await db.subscriptionPaymentProof.create({
    data: {
      businessId,
      invoiceId,
      submittedBy: userId,
      method: fields.method,
      reference: fields.reference,
      screenshot,
    },
    select: { id: true },
  })
  await db.platformAudit.create({
    data: {
      businessId,
      actorId: userId,
      action: 'Submitted proof ' + proof.id,
      reason: 'Payment review requested for invoice ' + invoiceId,
    },
  })
}
export { normalize as normalizeScreenshot }
