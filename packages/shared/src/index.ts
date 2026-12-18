import { orderLine } from './pos'
export * from './pos'
import { z } from 'zod'

export const id = z.uuid()
export const credentials = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(1).max(256),
})
export const session = z.object({ accessToken: z.string() })
export const role = z.enum(['OWNER', 'MANAGER', 'CASHIER', 'STAFF', 'CUSTOMER'])
export const branch = z.object({ id, name: z.string(), businessId: id })
export const profile = z.object({
  email: z.email(),
  memberships: z.array(z.object({ businessId: id, name: z.string(), role })),
})
export const staff = z.object({
  userId: id,
  email: z.email(),
  role,
  branchIds: z.array(id),
})
export const directoryUser = staff.extend({
  discountPercent: z.int().min(0).max(100),
})
export type DirectoryUser = z.infer<typeof directoryUser>
const reason = z.string().trim().min(1).max(160)
export const employeeRole = role.extract(['MANAGER', 'CASHIER', 'STAFF'])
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
const minutes = z.int().min(1).max(1440)
export const floorCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('add'), ...details, reason }),
  z.strictObject({
    action: z.literal('configure'),
    ...target,
    hourly,
    maintenance: z.boolean(),
  }),
  z.strictObject({
    action: z.literal('start'),
    ...target,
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
    action: z.enum(['pause', 'resume', 'stop']),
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
      hourly,
      status: z.enum(['Playing', 'Paused', 'Awaiting settlement']),
      items: orderLine.array(),
      activeMs: z.int().nonnegative(),
      fee: z.int().nonnegative(),
      startedAt: z.iso.datetime(),
      plannedEnd: z.iso.datetime().nullable(),
      walkIn: z.boolean(),
      discountPercent: z.int().min(0).max(100),
    })
    .nullable(),
})
export const floorSnapshot = z.object({
  serverTime: z.int(),
  tables: floorTable.array(),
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
