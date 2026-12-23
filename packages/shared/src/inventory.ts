import { z } from 'zod'

const id = z.uuid()
const reason = z.string().trim().min(1).max(160)
const page = z.coerce.number().int().min(1).max(100000).default(1)
export const historyPages = z.strictObject({ stock: page, expenses: page })
const threshold = z.int().min(0).max(1000000)
export const stockAlertCount = z.strictObject({ count: z.int().nonnegative() })
const supplierFields = {
  name: z.string().trim().min(1).max(100),
  contact: z.string().trim().max(100).default(''),
  phone: z.string().trim().max(40).default(''),
  email: z
    .string()
    .trim()
    .max(254)
    .pipe(z.union([z.literal(''), z.email()]))
    .default(''),
  address: z.string().trim().max(240).default(''),
  notes: z.string().trim().max(500).default(''),
}
const supplierTarget = {
  supplierId: id,
  version: z.int().nonnegative(),
  reason,
}
export const supplier = z.object({
  ...supplierFields,
  id,
  version: supplierTarget.version,
  archived: z.boolean(),
})
export type Supplier = z.infer<typeof supplier>
export const inventoryCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('addSupplier'),
    ...supplierFields,
    reason,
  }),
  z.strictObject({
    action: z.literal('editSupplier'),
    ...supplierTarget,
    ...supplierFields,
  }),
  z.strictObject({
    action: z.literal('archiveSupplier'),
    ...supplierTarget,
    archived: z.boolean(),
  }),
  z.strictObject({
    action: z.literal('assignSupplier'),
    itemId: id,
    supplierId: id.nullable(),
    previous: id.nullable(),
    reason,
  }),
  z.strictObject({
    action: z.literal('threshold'),
    itemId: id,
    previous: threshold,
    threshold,
  }),
  z.strictObject({
    action: z.literal('adjust'),
    supplierId: id.optional(),
    itemId: id,
    requestId: id,
    delta: z
      .int()
      .min(-1000000)
      .max(1000000)
      .refine((n) => n !== 0),
    reason,
  }),
  z.strictObject({
    action: z.literal('expense'),
    requestId: id,
    amount: z.int().positive().max(99999999999),
    category: z.string().trim().min(1).max(50),
    description: reason,
    spentOn: z.iso
      .date()
      .min(10)
      .refine((date) => date >= '0001-01-01'),
  }),
  z.strictObject({ action: z.literal('voidExpense'), expenseId: id, reason }),
])
export const stockCounts = z.object({
  onHand: z.int().nonnegative(),
  reserved: z.int().nonnegative(),
  available: z.int().nonnegative(),
})
export const inventory = z.object({
  suppliers: supplier.array(),
  items: z.array(
    stockCounts.extend({
      id,
      name: z.string(),
      archived: z.boolean(),
      supplierId: id.nullable(),
      lowStockThreshold: threshold,
      alert: z
        .enum(['Low stock', 'Out of stock', 'Fully reserved', 'Shortage'])
        .nullable(),
    }),
  ),
  movements: z.array(
    z.object({
      id,
      name: z.string(),
      actor: z.string(),
      at: z.iso.datetime(),
      kind: z.enum(['ADJUSTMENT', 'SALE', 'REFUND']),
      delta: z.int(),
      balance: z.int().nonnegative(),
      reason,
      supplierName: z.string().nullable(),
      receiptId: id.nullable(),
    }),
  ),
  expenses: z.array(
    z.object({
      id,
      category: z.string(),
      actor: z.string(),
      description: z.string(),
      amount: z.int().positive(),
      spentOn: z.iso.date(),
      voidedAt: z.iso.datetime().nullable(),
      voidReason: reason.nullable(),
      approver: z.string().nullable(),
    }),
  ),
  moreStock: z.boolean(),
  moreExpenses: z.boolean(),
})
export const recorded = z.object({ id })
export type Inventory = z.infer<typeof inventory>
export type InventoryCommand = z.infer<typeof inventoryCommand>
export type HistoryPages = z.infer<typeof historyPages>
