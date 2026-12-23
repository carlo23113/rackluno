import { stockCounts } from './inventory'
import { storeDetails } from './settings'
import { pricingSnapshot } from './pricing'
import { z } from 'zod'

const id = z.uuid()
const cents = z.int().nonnegative()
const reason = z.string().trim().min(1).max(160)
const quantity = z.int().min(1).max(99)
export const tender = z.enum(['CASH', 'GCASH', 'MAYA', 'CARD'])
const payment = z.strictObject({ method: tender, amount: z.int().positive() })
const target = { sessionId: id, tableId: id, version: z.int().nonnegative() }
const cart = z
  .array(z.strictObject({ itemId: id, quantity }))
  .min(1)
  .max(100)
  .refine(
    (lines) => new Set(lines.map((line) => line.itemId)).size === lines.length,
  )
export const productThumbnail = z.enum([
  'auto',
  'food',
  'drink',
  'snacks',
  'water',
  'coffee',
  'beer',
  'item',
])
export type ProductThumbnail = z.infer<typeof productThumbnail>
const purchaseCost = cents.max(100000000).nullable()
const details = {
  purchaseCost: purchaseCost.optional(),
  thumbnail: productThumbnail,
  name: z.string().trim().min(1).max(60),
  price: z.int().positive().max(100000000),
  category: z.string().trim().min(1).max(40),
}
const openingStock = z.int().min(0).max(1000000).optional()
const productTarget = { itemId: id, version: z.int().nonnegative(), reason }
export const productCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('menu'), ...details, openingStock }),
  z.strictObject({
    action: z.literal('editProduct'),
    ...details,
    ...productTarget,
  }),
  z.strictObject({
    action: z.literal('archiveProduct'),
    ...productTarget,
    archived: z.boolean(),
  }),
])
export type ProductCommand = z.infer<typeof productCommand>
export const posCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('basket'), ...target, items: cart }),
  z.strictObject({
    action: z.literal('counter'),
    items: cart,
    shiftId: id,
    checkoutKey: id,
    payments: payment.array().min(1).max(4),
  }),
  z.strictObject({
    action: z.literal('menu'),
    ...details,
    category: details.category.optional(),
    thumbnail: productThumbnail.optional(),
    openingStock,
  }),
  z.strictObject({
    action: z.literal('order'),
    ...target,
    itemId: id,
    quantity,
  }),
  z.strictObject({ action: z.literal('void'), ...target, lineId: id, reason }),
  z.strictObject({ action: z.literal('open'), opening: cents }),
  z.strictObject({ action: z.literal('close'), shiftId: id, counted: cents }),
  z.strictObject({
    action: z.literal('checkout'),
    ...target,
    shiftId: id,
    checkoutKey: id,
    payments: payment.array().max(4),
  }),
  z.strictObject({
    action: z.literal('refund'),
    receiptId: id,
    shiftId: id,
    reason,
  }),
])
const menuItem = z.object({ id, name: z.string(), price: cents })
export const orderLine = menuItem.extend({ itemId: id, quantity })
export const receipt = z.object({
  id,
  sessionId: id.nullable(),
  issuedAt: z.iso.datetime(),
  refundedAt: z.iso.datetime().nullable(),
  cashier: z.string(),
  branchName: z.string(),
  storeDetails: storeDetails.nullable(),
  tableName: z.string(),
  fee: cents,
  discountPercent: cents,
  discount: cents,
  pricing: pricingSnapshot.nullable(),
  overtimeMs: cents,
  total: cents,
  hourly: cents,
  activeMs: cents,
  items: orderLine.array(),
  payments: payment.extend({ source: z.enum(['MANUAL', 'GATEWAY']) }).array(),
})
const menuEntry = menuItem.extend({
  thumbnail: productThumbnail,
  ...stockCounts.shape,
  category: z.string(),
  version: z.int().nonnegative(),
})
export const product = menuEntry.extend({
  purchaseCost,
  archived: z.boolean(),
})
export type Product = z.infer<typeof product>
export const register = z.object({
  menu: menuEntry.array(),
  shift: z
    .object({
      id,
      openedAt: z.iso.datetime(),
      closedAt: z.iso.datetime().nullable(),
      opening: cents,
      counted: cents.nullable(),
      expected: z.int(),
      variance: z.int().nullable(),
      totals: z.array(
        z.object({
          method: tender,
          sales: cents,
          refunds: cents,
          net: z.int(),
        }),
      ),
    })
    .nullable(),
  receipts: z.array(
    receipt.pick({
      id: true,
      tableName: true,
      total: true,
      issuedAt: true,
      refundedAt: true,
    }),
  ),
})
export const posResult = z.object({ receipt: receipt.nullable() })
export type PosCommand = z.infer<typeof posCommand>
export type Register = z.infer<typeof register>
export type Receipt = z.infer<typeof receipt>
export type Tender = z.infer<typeof tender>

export const closeout = z.array(
  z.object({
    branchId: id,
    name: z.string(),
    shift: register.shape.shift,
    sessions: z.array(
      z.object({
        sessionId: id,
        tableId: id,
        version: z.int(),
        name: z.string(),
        stopped: z.boolean(),
        fee: cents,
        items: orderLine.array(),
      }),
    ),
  }),
)
export type Closeout = z.infer<typeof closeout>

const saleDate = z.iso
  .date()
  .refine((day) => day >= '2000-01-01' && day < '2100-01-01')
export const receiptHistoryQuery = z
  .strictObject({
    search: z.string().trim().min(1).max(120).optional(),
    from: saleDate.optional(),
    to: saleDate.optional(),
    method: tender.optional(),
    status: z.enum(['paid', 'refunded']).optional(),
    kind: z.enum(['counter', 'table']).optional(),
    before: z.iso.datetime({ precision: 3 }).optional(),
    beforeId: id.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to)
  .refine((q) => Boolean(q.before) === Boolean(q.beforeId))

export const receiptHistory = z.object({
  receipts: receipt
    .pick({
      id: true,
      issuedAt: true,
      refundedAt: true,
      cashier: true,
      tableName: true,
      total: true,
    })
    .extend({ methods: tender.array() })
    .array(),
  more: z.boolean(),
})
export type ReceiptHistoryQuery = z.infer<typeof receiptHistoryQuery>
export type ReceiptHistory = z.infer<typeof receiptHistory>
