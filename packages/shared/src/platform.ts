import { z } from 'zod'

const label = z.string().trim().min(1).max(80)
const reason = z.string().trim().min(1).max(160)
const price = z.int().min(0).max(2147483647)
export const feature = z.enum([
  'TIMERS',
  'POS',
  'INVENTORY',
  'REPORTS',
  'RESERVATIONS',
  'MEMBERSHIPS',
])
export type Feature = z.infer<typeof feature>
export const featureNames: Record<Feature, string> = {
  TIMERS: 'Table timers',
  POS: 'POS',
  INVENTORY: 'Inventory',
  REPORTS: 'Advanced reports',
  RESERVATIONS: 'Reservations',
  MEMBERSHIPS: 'Memberships',
}
export const cycle = z.enum(['MONTHLY', 'YEARLY'])
const limit = z.int().positive().max(2147483647).nullable()
export const entitlements = z.object({
  tableLimit: limit,
  branchLimit: limit,
  features: z
    .array(feature)
    .max(feature.options.length)
    .refine((values) => new Set(values).size === values.length),
})
export const planFields = entitlements.extend({
  name: label,
  monthlyPrice: price,
  yearlyPrice: price,
  discount: z.int().min(0).max(100),
})
export const catalogPlan = planFields.extend({
  id: z.uuid(),
  version: z.int().nonnegative(),
})
export type CatalogPlan = z.infer<typeof catalogPlan>
export const savePlan = planFields
  .extend({
    existing: catalogPlan.pick({ id: true, version: true }).optional(),
    reason,
  })
  .strict()
export type SavePlan = z.infer<typeof savePlan>
export function yearlyTotal(plan: { yearlyPrice: number; discount: number }) {
  return Math.round((plan.yearlyPrice * (100 - plan.discount)) / 100)
}
export const proofSize = 5 * 1024 * 1024
export const paymentMethods = ['GCash', 'Maya', 'Bank transfer'] as const
export const proofFields = z.strictObject({
  method: z.enum(paymentMethods),
  reference: z
    .string()
    .trim()
    .min(3)
    .max(80)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9 ._/-]*$/),
  subscriptionVersion: z
    .string()
    .regex(/^\d{1,9}$/)
    .transform(Number),
})
export type ProofFields = z.infer<typeof proofFields>
export const proofImage = z.object({
  jpeg: z.string().min(1),
  reference: z.string(),
  submittedBy: z.string(),
})
export const proofSummary = z.object({
  id: z.uuid(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
  method: z.enum(paymentMethods),
  submittedAt: z.iso.datetime(),
  reviewedAt: z.iso.datetime().nullable(),
  rejection: z.string().nullable(),
})
export type ProofSummary = z.infer<typeof proofSummary>
const target = {
  businessId: z.uuid(),
  subscriptionVersion: z.int().nonnegative(),
  reason,
}
export const states = z.enum(['TRIAL', 'ACTIVE', 'PAUSED', 'CANCELLED'])
export const billingAccess = z.object({
  state: z.enum([
    'UNASSIGNED',
    'ACTIVE',
    'TRIAL',
    'PAUSED',
    'CANCELLED',
    'GRACE',
    'EXPIRED',
    'OVERDUE',
  ]),
  allowed: z.boolean(),
  through: z.iso.date().nullable(),
})
export type BillingAccess = z.infer<typeof billingAccess>
export const renewalRequest = z.strictObject({
  planId: z.uuid(),
  planVersion: z.int().nonnegative(),
  cycle,
  subscriptionVersion: z.int().nonnegative(),
})
export type RenewalRequest = z.infer<typeof renewalRequest>
const graceDays = z.int().min(0).max(90)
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
    planId: z.uuid(),
    planVersion: z.int().nonnegative(),
    cycle,
    subscriptionStatus: states,
    graceDays: graceDays.optional(),
    nextBill: z.iso.date(),
  }),
  z.strictObject({ ...target, action: z.literal('ISSUE') }),
  z.strictObject({
    ...target,
    action: z.enum(['APPROVE', 'REJECT']),
    invoiceId: z.uuid(),
    proofId: z.uuid(),
  }),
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
    access: billingAccess,
    graceDays,
    branches: z.int(),
    members: z.int(),
    subscriptionVersion: z.int(),
    planId: z.uuid().nullable(),
    cycle,
    amount: price.nullable(),
    plan: label.nullable(),
    monthlyPrice: price.nullable(),
    subscriptionStatus: states.or(z.literal('UNASSIGNED')),
    nextBill: z.iso.date().nullable(),
    invoices: z.array(
      z.object({
        id: z.uuid(),
        proof: proofSummary.nullable(),
        requestedPlanId: z.uuid().nullable(),
        plan: label,
        cycle,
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

export const ownerBilling = z.object({
  subscriptionStatus: tenants.element.shape.subscriptionStatus,
  planId: z.uuid().nullable(),
  plan: label.nullable(),
  cycle,
  nextBill: z.iso.date().nullable(),
  graceDays,
  access: billingAccess,
  subscriptionVersion: z.int(),
  subscriptions: catalogPlan.array(),
  invoices: tenants.element.shape.invoices,
})
export type OwnerBilling = z.infer<typeof ownerBilling>
