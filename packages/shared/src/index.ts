import { z } from 'zod'

export const id = z.uuid()
export const credentials = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(1).max(256),
})
export const session = z.object({ accessToken: z.string() })
export const role = z.enum(['OWNER', 'MANAGER', 'CASHIER', 'STAFF'])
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
const reason = z.string().trim().min(1).max(160)
export const createBranch = z.strictObject({
  name: z.string().trim().min(1).max(80),
  reason,
})
export const assignment = z.strictObject({ userId: id, reason })
export type Profile = z.infer<typeof profile>
export type Branch = z.infer<typeof branch>
export type Staff = z.infer<typeof staff>
export type Schema<T> = z.ZodType<T>
