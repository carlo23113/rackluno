import { operatingHours } from './hours'
import { pricingRules } from './pricing'
import { z } from 'zod'
const id = z.uuid()
const percent = z.int().min(0).max(100)
const stamp = z.iso.datetime()
const reason = z.string().trim().min(1).max(160)
export const bookingCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('enroll'),
    email: z.email().max(254).toLowerCase(),
    password: z.string().min(16).max(256),
    discountPercent: percent,
    reason,
  }),
  z.strictObject({
    action: z.literal('discount'),
    customerId: id,
    discountPercent: percent,
    reason,
  }),
  z.strictObject({
    action: z.literal('reserve'),
    tableId: id,
    customerId: id.optional(),
    startsAt: stamp,
    endsAt: stamp,
  }),
  z.strictObject({ action: z.literal('cancel'), reservationId: id, reason }),
])
export const availabilityQuery = z
  .strictObject({
    tableId: id,
    startsAt: stamp,
    endsAt: stamp,
  })
  .refine((q) => Date.parse(q.startsAt) < Date.parse(q.endsAt))
export type AvailabilityQuery = z.infer<typeof availabilityQuery>
export const availabilityResult = z.strictObject({
  conflict: z
    .discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('maintenance') }),
      z.strictObject({
        kind: z.literal('reservation'),
        startsAt: stamp,
        endsAt: stamp,
      }),
      z.strictObject({ kind: z.literal('walkIn'), endsAt: stamp.nullable() }),
    ])
    .nullable(),
  alternatives: z.array(z.strictObject({ id, name: z.string() })),
})
export type AvailabilityResult = z.infer<typeof availabilityResult>

export const bookingList = z.object({
  serverTime: z.int(),
  operatingHours: operatingHours.nullable(),
  tables: z.array(
    z.object({
      id,
      name: z.string(),
      hourly: z.int().positive().optional(),
      pricing: pricingRules.optional(),
      version: z.int().optional(),
      maintenance: z.boolean(),
      occupied: z.boolean().optional(),
    }),
  ),
  customers: z.array(
    z.object({ userId: id, email: z.string(), discountPercent: percent }),
  ),
  reservations: z.array(
    z.object({
      id,
      tableId: id,
      customerId: id,
      startsAt: stamp,
      endsAt: stamp,
      checkedIn: z.boolean(),
    }),
  ),
})
export type BookingList = z.infer<typeof bookingList>
export type BookingCommand = z.infer<typeof bookingCommand>

export const calendarQuery = z.strictObject({
  date: z.iso
    .date()
    .refine((value) => value >= '2000-01-01' && value < '2100-01-01'),
})
// Availability is visible to other customers. Keep identities and booking IDs out.
export const calendarDay = z.strictObject({
  serverTime: z.int(),
  operatingHours: operatingHours.nullable(),
  tables: z.array(
    z.strictObject({
      id,
      name: z.string(),
      category: z.string(),
      maintenance: z.boolean(),
      occupied: z.boolean().optional(),
      walkIn: z
        .strictObject({ startsAt: stamp, endsAt: stamp.nullable() })
        .optional(),
      reservations: z.array(
        z.strictObject({
          startsAt: stamp,
          endsAt: stamp,
          checkedIn: z.boolean().optional(),
        }),
      ),
    }),
  ),
})
export type CalendarDay = z.infer<typeof calendarDay>
