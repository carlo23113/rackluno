import { pricingRules, pricingSnapshot } from './pricing'
export * from './pricing'
export * from './settings'
export * from './audit'
import { operatingHours } from './hours'
export * from './hours'
export * from './display'
import { orderLine } from './pos'
export * from './pos'
import { z } from 'zod'

export const id = z.uuid()
export const credentials = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(1).max(256),
})
export const forgotPassword = z.strictObject({ email: credentials.shape.email })
export const newPassword = z.string().min(16).max(256)
export const changePassword = z.strictObject({
  currentPassword: credentials.shape.password,
  newPassword,
})
export const passwordResetToken = z.string().regex(/^[A-Za-z0-9_-]{64}$/)
export const resetPassword = z.strictObject({
  token: passwordResetToken,
  newPassword,
})
export const session = z.object({ accessToken: z.string() })
export const role = z.enum(['OWNER', 'MANAGER', 'CASHIER', 'STAFF', 'CUSTOMER'])
export const permission = z.enum([
  'OPERATIONS',
  'TABLES',
  'PRODUCTS',
  'REGISTER_ADMIN',
  'INVENTORY',
  'REPORTS',
  'AUDIT',
])
export type Permission = z.infer<typeof permission>
export const permissionLabels: Record<Permission, string> = {
  OPERATIONS: 'Run sessions, bookings, checkout and shifts',
  TABLES: 'Manage tables, rates, categories and layouts',
  PRODUCTS: 'Manage products, categories, prices and thumbnails',
  REGISTER_ADMIN: 'Manage voids, refunds and branch receipts',
  INVENTORY: 'Manage stock and expenses',
  REPORTS: 'View business reports for assigned branches',
  AUDIT: 'View audit logs for assigned branches',
}
export function rolePermissions(job: z.infer<typeof role>): Permission[] {
  if (job === 'OWNER') return [...permission.options]
  if (job === 'MANAGER') return permission.options.filter((p) => p !== 'AUDIT')
  return job === 'CASHIER' ? ['OPERATIONS'] : []
}
const permissions = z.array(permission).max(permission.options.length)
export function effectivePermissions(member: {
  role: z.infer<typeof role>
  customPermissions: boolean
  permissions: string[]
}) {
  if (
    member.role === 'OWNER' ||
    member.role === 'CUSTOMER' ||
    !member.customPermissions
  )
    return rolePermissions(member.role)
  return permissions.parse(member.permissions)
}
export const branch = z.object({ id, name: z.string(), businessId: id })
import { billingAccess, entitlements } from './platform'
export * from './platform'
export const profile = z.object({
  platformOwner: z.boolean(),
  email: z.email(),
  memberships: z.array(
    z.object({
      businessId: id,
      name: z.string(),
      role,
      permissions,
      entitlements,
      access: billingAccess,
    }),
  ),
})
export const staff = z.object({
  userId: id,
  email: z.email(),
  role,
  branchIds: z.array(id),
})
export const directoryUser = staff.extend({
  canForceLogout: z.boolean(),
  openShiftBranchIds: z.array(z.string()),
  active: z.boolean(),
  permissions,
  accessVersion: z.int().nonnegative(),
  discountPercent: z.int().min(0).max(100),
})
export type DirectoryUser = z.infer<typeof directoryUser>
const reason = z.string().trim().min(1).max(160)
export const forceLogout = z.strictObject({ userId: id, reason })
export const logoutAll = z.strictObject({})
export const accountStatus = z.strictObject({
  userId: id,
  active: z.boolean(),
  version: z.int().nonnegative(),
  reason,
})
export type AccountStatus = z.infer<typeof accountStatus>
export const employeeRole = role.extract(['MANAGER', 'CASHIER', 'STAFF'])
export const updateAccess = z
  .strictObject({
    userId: id,
    role: employeeRole,
    version: z.int().nonnegative(),
    permissions,
    branchIds: z.array(id),
    reason,
  })
  .refine(
    (v) =>
      new Set(v.branchIds).size === v.branchIds.length &&
      new Set(v.permissions).size === v.permissions.length,
  )
  .refine(
    (v) =>
      v.permissions.includes('OPERATIONS') ||
      !v.permissions.some((p) => p === 'TABLES' || p === 'REGISTER_ADMIN'),
  )
export type UpdateAccess = z.infer<typeof updateAccess>
export const createEmployee = credentials.extend({
  password: z.string().min(16).max(256),
  role: employeeRole,
  branchId: id,
  reason,
})
export type CreateEmployee = z.infer<typeof createEmployee>
export const createBranch = z.strictObject({
  name: z.string().trim().min(1).max(80),
  reason,
})
export const assignment = z.strictObject({ userId: id, reason })
export type Profile = z.infer<typeof profile>
export type Branch = z.infer<typeof branch>
export type Staff = z.infer<typeof staff>
export type Schema<T> = z.ZodType<T>

const hourly = z.int().min(1).max(100000000)
const version = z.int().nonnegative()
const target = { tableId: id, version, reason }
const details = {
  name: z.string().trim().min(1).max(60),
  category: z.string().trim().min(1).max(40),
  hourly,
}
const room = z.string().trim().min(1).max(60)
const placement = {
  posX: z.int().min(0).max(1060),
  posY: z.int().min(0).max(100000),
  rotation: z.int().min(0).max(359),
}
export const categorySchema = z.object({
  id,
  name: details.category,
  hourly,
  version,
})
export type TableCategory = z.infer<typeof categorySchema>
export const archivedTable = z.object({ id, ...details, room, version })
export type ArchivedTable = z.infer<typeof archivedTable>
export const historyPage = z.coerce
  .number()
  .int()
  .min(1)
  .max(1000000)
  .default(1)
export const tableHistory = z.object({
  more: z.boolean(),
  sessions: z.array(
    z.object({
      id,
      startedAt: z.iso.datetime(),
      hourly,
      fee: z.int().nonnegative(),
      activeMs: z.int().nonnegative(),
      status: z.enum(['Playing', 'Paused', 'Awaiting settlement', 'Settled']),
      visits: z.array(
        z.object({
          enteredAt: z.iso.datetime(),
          leftAt: z.iso.datetime().nullable(),
          transferred: z.boolean(),
        }),
      ),
    }),
  ),
})
const minutes = z.int().min(1).max(1440)
export const floorCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('add'),
    ...details,
    hourly: hourly.optional(),
    room: room.optional(),
    reason,
  }),
  z.strictObject({ action: z.literal('edit'), ...target, ...details, room }),
  z.strictObject({
    action: z.literal('archive'),
    ...target,
    archived: z.boolean(),
  }),
  z.strictObject({ action: z.literal('position'), ...target, ...placement }),
  z.strictObject({
    action: z.literal('category'),
    name: details.category,
    hourly,
    existing: z.strictObject({ id, version }).optional(),
    reason,
  }),
  z.strictObject({ action: z.literal('removeCategory'), id, version, reason }),
  z.strictObject({
    action: z.literal('configure'),
    ...target,
    hourly,
    maintenance: z.boolean(),
  }),
  z.strictObject({
    action: z.literal('start'),
    ...target,
    packageName: z.string().trim().min(1).max(60).optional(),
    reservationId: id.optional(),
    minutes: minutes.optional(),
    customerId: id.optional(),
  }),
  z.strictObject({
    action: z.literal('extend'),
    ...target,
    sessionId: id,
    minutes,
  }),
  z.strictObject({
    action: z.enum(['pause', 'resume', 'stop', 'externalSettlement']),
    ...target,
    sessionId: id,
  }),
  z.strictObject({
    action: z.literal('transfer'),
    ...target,
    sessionId: id,
    destinationId: id,
    destinationVersion: version,
  }),
])
export const floorTable = z.object({
  pricing: pricingRules,
  room,
  posX: placement.posX.nullable(),
  posY: placement.posY.nullable(),
  rotation: placement.rotation,
  id,
  ...details,
  version,
  maintenance: z.boolean(),
  reservation: z
    .object({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime() })
    .nullable(),
  play: z
    .object({
      id,
      pricing: pricingSnapshot,
      overtime: z.boolean(),
      pauses: z.array(
        z.object({
          startedAt: z.iso.datetime(),
          endedAt: z.iso.datetime().nullable(),
        }),
      ),
      hourly,
      status: z.enum(['Playing', 'Paused', 'Awaiting settlement']),
      items: orderLine.array(),
      activeMs: z.int().nonnegative(),
      fee: z.int().nonnegative(),
      startedAt: z.iso.datetime(),
      plannedEnd: z.iso.datetime().nullable(),
      walkIn: z.boolean(),
      reservedUntil: z.iso.datetime().optional(),
      discountPercent: z.int().min(0).max(100),
    })
    .nullable(),
})
export const floorSnapshot = z.object({
  operatingHours: operatingHours.nullable(),
  tableLimitReached: z.boolean(),
  serverTime: z.int(),
  tables: floorTable.array(),
  categories: categorySchema.array(),
  archived: archivedTable.array(),
})
export const subscription = z.strictObject({
  businessId: id,
  branchId: id,
  token: z.string().min(1).max(2048),
})
export type FloorTable = z.infer<typeof floorTable>
export type FloorCommand = z.infer<typeof floorCommand>
export * from './inventory'
export * from './reports'
export * from './bookings'
export * from './monitoring'
