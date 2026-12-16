import type { Tender } from '@rackluno/shared'
export const methodNames: Record<Tender, string> = {
  CASH: 'Cash',
  GCASH: 'GCash',
  MAYA: 'Maya',
  CARD: 'Card',
}
const money = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
})
export function php(cents: number) {
  return money.format(cents / 100)
}
export function centavos(input: string | number) {
  const value = String(input)
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return NaN
  const [whole, fraction = ''] = value.split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : NaN
}
export function localStamp(iso: string) {
  return new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}
