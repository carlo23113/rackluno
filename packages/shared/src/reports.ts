import { z } from 'zod'
import { tender } from './pos'

const date = z.iso.date().refine((v) => v >= '2000-01-01' && v < '2100-01-01')
export const reportQuery = z
  .strictObject({
    from: date,
    to: date,
    interval: z.enum(['daily', 'weekly', 'monthly']),
    branchId: z.uuid().optional(),
    costPercent: z.coerce.number().int().min(0).max(100).default(0),
  })
  .refine(
    (q) =>
      q.from <= q.to && Date.parse(q.to) - Date.parse(q.from) < 366 * 86400000,
  )

const number = z.int()
const totals = z.object({
  sales: number,
  refunds: number,
  gross: number,
  returned: number,
  net: number,
  tableRevenue: number,
  productRevenue: number,
  expenses: number,
  productCost: number,
  recordedCost: number,
  estimatedCost: number,
  fallbackUnits: number,
  profit: number,
  activeMs: number,
  capacityMs: number,
  occupancyBps: number.nullable(),
})
const branchInfo = { branchId: z.uuid(), branch: z.string() }
export const report = z.object({
  generatedAt: z.iso.datetime(),
  query: reportQuery,
  totals,
  trend: totals.extend({ start: date, end: date }).array(),
  branches: totals.extend(branchInfo).array(),
  hours: z.object({ hour: number, activeMs: number }).array().length(24),
  tables: z
    .object({
      ...branchInfo,
      id: z.uuid(),
      name: z.string(),
      sales: number,
      refunds: number,
      net: number,
    })
    .array(),
  products: z
    .object({
      ...branchInfo,
      id: z.uuid(),
      name: z.string(),
      units: number,
      cost: number,
      grossProfit: number,
      fallbackUnits: number,
      net: number,
    })
    .array(),
  employees: z
    .object({
      email: z.string(),
      starts: number,
      orders: number,
      sales: number,
      voids: number,
      refunds: number,
      adjustments: number,
      expenses: number,
    })
    .array(),
  categories: z
    .object({ name: z.string(), amount: number, count: number })
    .array(),
  payments: z
    .object({ method: tender, gross: number, returned: number, net: number })
    .array(),
  reconciliation: z
    .object({
      paymentNet: number,
      difference: number,
      itemDifference: number,
      mismatches: number,
    })
    .strict(),
})
export type ReportQuery = z.infer<typeof reportQuery>
export type Report = z.infer<typeof report>

export const closingQuery = z.strictObject({ branchId: z.uuid(), date })
const drawer = z.object({
  id: z.uuid(),
  cashier: z.string(),
  openedAt: z.iso.datetime(),
  closedAt: z.iso.datetime().nullable(),
  opening: number,
  priorNet: number,
  cashSales: number,
  cashRefunds: number,
  expected: number,
  counted: number.nullable(),
  variance: number.nullable(),
})
export const dailyClosing = report
  .pick({
    generatedAt: true,
    payments: true,
    reconciliation: true,
    categories: true,
  })
  .extend({
    ...branchInfo,
    date,
    cutoff: z.iso.datetime(),
    totals: totals.omit({
      activeMs: true,
      capacityMs: true,
      occupancyBps: true,
    }),
    unsettled: number.nonnegative(),
    drawers: drawer.array(),
    cash: z.object({
      expected: number,
      counted: number,
      closedExpected: number,
      variance: number,
      pending: number.nonnegative(),
      discrepancies: number.nonnegative(),
      difference: number,
    }),
  })
export type ClosingQuery = z.infer<typeof closingQuery>
export type DailyClosing = z.infer<typeof dailyClosing>
