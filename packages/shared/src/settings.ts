import { z } from 'zod'

const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\r\n\p{Cc}]*$/u)
const contact = z.strictObject({
  address: line(200),
  phone: line(32).refine(
    (value) => !value || (/^[+0-9 ()-]+$/.test(value) && /\d/.test(value)),
  ),
  contactEmail: z
    .string()
    .trim()
    .max(254)
    .pipe(z.union([z.literal(''), z.email()])),
  receiptFooter: line(160),
})
const profile = contact.extend({
  name: line(80).min(1),
  settingsVersion: z.int().nonnegative(),
})
const locationProfile = profile.extend({ openingHours: line(120) })
export const storeSettings = z.strictObject({
  business: profile,
  branches: z.array(locationProfile.extend({ id: z.uuid() })),
})
const reason = line(160).min(1)
export const saveStoreSettings = z.discriminatedUnion('scope', [
  z.strictObject({ scope: z.literal('business'), profile, reason }),
  z.strictObject({
    scope: z.literal('branch'),
    branchId: z.uuid(),
    profile: locationProfile,
    reason,
  }),
])
export type StoreSettings = z.infer<typeof storeSettings>
export type SaveStoreSettings = z.infer<typeof saveStoreSettings>
export const storeDetails = contact.extend({
  businessName: z.string(),
  openingHours: z.string(),
})

type Contact = z.infer<typeof contact>
export function receiptDetails(
  business: Contact & { name: string },
  branch: Contact & { openingHours: string },
): z.infer<typeof storeDetails> {
  return {
    businessName: business.name,
    address: branch.address || business.address,
    phone: branch.phone || business.phone,
    contactEmail: branch.contactEmail || business.contactEmail,
    receiptFooter: branch.receiptFooter || business.receiptFooter,
    openingHours: branch.openingHours,
  }
}
