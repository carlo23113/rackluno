import { z } from 'zod'

const money = z.int().min(0).max(100000000)
export const billingPackage = z.strictObject({
  name: z.string().trim().min(1).max(60),
  minutes: z.int().min(1).max(1440),
  price: money,
})
export const pricingRules = z
  .strictObject({
    rounding: z.enum(['SECOND', 'MINUTE', 'HOUR']).default('SECOND'),
    minimum: money.default(0),
    graceMinutes: z.int().min(0).max(60).default(0),
    overtime: z.boolean().default(false),
    overtimeHourly: money.default(0),
    packages: z.array(billingPackage).max(20).default([]),
    happyHour: z
      .strictObject({
        days: z.array(z.int().min(0).max(6)).min(1).max(7),
        startMinute: z.int().min(0).max(1439),
        endMinute: z.int().min(1).max(1440),
        hourly: money.refine((value) => value > 0),
      })
      .refine(
        (value) => value.startMinute < value.endMinute,
        'End must follow start',
      )
      .nullable()
      .default(null),
  })
  .refine(
    (value) =>
      new Set(value.packages.map((p) => p.name)).size === value.packages.length,
    'Package names must be unique',
  )
export const pricingSnapshot = z.object({
  rounding: z.enum(['SECOND', 'MINUTE', 'HOUR']).default('SECOND'),
  minimum: money.default(0),
  graceMinutes: z.int().min(0).max(60).default(0),
  overtimeHourly: money.default(0),
  package: billingPackage.nullable().default(null),
  includedEnd: z.iso.datetime().nullable().default(null),
  happyHour: z.boolean().default(false),
})
export type PricingRules = z.infer<typeof pricingRules>
export type PricingSnapshot = z.infer<typeof pricingSnapshot>

export const businessPricing = z.object({
  version: z.int().nonnegative(),
  pricing: pricingRules,
})
export const saveBusinessPricing = businessPricing
  .strict()
  .extend({ reason: z.string().trim().min(1).max(160) })
export type BusinessPricing = z.infer<typeof businessPricing>
export type SaveBusinessPricing = z.infer<typeof saveBusinessPricing>
