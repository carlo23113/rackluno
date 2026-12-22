import { z } from 'zod'

const day = z.iso
  .date()
  .refine((value) => value >= '2000-01-01' && value < '2100-01-01')
const filter = z.string().trim().min(1).max(160)
export const auditQuery = z
  .strictObject({
    scope: z.union([z.uuid(), z.literal('global')]).optional(),
    from: day.optional(),
    to: day.optional(),
    actor: filter.optional(),
    action: filter.optional(),
    search: filter.optional(),
    before: z.iso.datetime({ precision: 3 }).optional(),
    beforeId: z.uuid().optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to)
  .refine((q) => !!q.before === !!q.beforeId)
export type AuditQuery = z.infer<typeof auditQuery>
export const auditPage = z.strictObject({
  more: z.boolean(),
  events: z.array(
    z.strictObject({
      id: z.uuid(),
      at: z.iso.datetime(),
      actor: z.string(),
      scope: z.string(),
      action: z.string(),
      reason: z.string(),
      targetId: z.string().nullable(),
    }),
  ),
})
export type AuditPage = z.infer<typeof auditPage>
