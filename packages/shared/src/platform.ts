import { z } from 'zod'

const label = z.string().trim().min(1).max(80)
const reason = z.string().trim().min(1).max(160)
const price = z.int().min(0).max(2147483647)
const target = {
  businessId: z.uuid(),
  subscriptionVersion: z.int().nonnegative(),
  reason,
}
export const states = z.enum(['TRIAL', 'ACTIVE', 'PAUSED', 'CANCELLED'])
export const platformCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('CREATE'),
    name: label,
    email: z.email().max(254).toLowerCase(),
    password: z.string().min(16).max(256),
    reason,
  }),
  z.strictObject({
    ...target,
    action: z.literal('SUBSCRIBE'),
    plan: label,
    monthlyPrice: price,
    subscriptionStatus: states,
    nextBill: z.iso.date(),
  }),
  z.strictObject({ ...target, action: z.literal('ISSUE') }),
  z.strictObject({
    ...target,
    action: z.enum(['PAY', 'VOID']),
    invoiceId: z.uuid(),
  }),
])
export type PlatformCommand = z.infer<typeof platformCommand>
export const tenants = z.array(
  z.object({
    id: z.uuid(),
    name: z.string(),
    owners: z.array(z.string()),
    branches: z.int(),
    members: z.int(),
    subscriptionVersion: z.int(),
    plan: label.nullable(),
    monthlyPrice: price.nullable(),
    subscriptionStatus: states.or(z.literal('UNASSIGNED')),
    nextBill: z.iso.date().nullable(),
    invoices: z.array(
      z.object({
        id: z.uuid(),
        plan: label,
        amount: price,
        due: z.iso.date(),
        status: z.enum(['OPEN', 'PAID', 'VOID']),
        paidAt: z.iso.datetime().nullable(),
      }),
    ),
    history: z.array(
      z.object({
        id: z.uuid(),
        action: z.string(),
        reason: z.string(),
        actor: z.string(),
        at: z.iso.datetime(),
      }),
    ),
  }),
)
export type Tenant = z.infer<typeof tenants>[number]
