import { z } from 'zod'

export const displaySettings = z.strictObject({ key: z.uuid().nullable() })
export const displayCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('enable'), key: z.null() }),
  z.strictObject({ action: z.enum(['disable', 'replace']), key: z.uuid() }),
])
export type DisplayCommand = z.infer<typeof displayCommand>
export const displaySnapshot = z.strictObject({
  business: z.string(),
  branch: z.string(),
  serverTime: z.int(),
  tables: z.array(
    z.strictObject({
      name: z.string(),
      room: z.string(),
      status: z.enum([
        'Available',
        'Closed',
        'Reserved',
        'Maintenance',
        'Playing',
        'Paused',
        'Finishing',
      ]),
      activeMs: z.int().nonnegative().nullable(),
      endsAt: z.int().nullable(),
      overtime: z.boolean(),
    }),
  ),
})
export type DisplaySnapshot = z.infer<typeof displaySnapshot>
export type DisplayTable = DisplaySnapshot['tables'][number]
