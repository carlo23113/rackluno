import { tender, type Tender } from '@rackluno/shared'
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

// Only the portion kept in the drawer belongs in the settlement.
export function calculateTender(due: number, amounts: Record<Tender, string>) {
  const payments: { method: Tender; amount: number }[] = []
  let cashDue = due
  let received = 0
  for (const method of tender.options) {
    const input = amounts[method]
    if (input === '') continue
    const amount = centavos(input)
    if (!Number.isSafeInteger(amount))
      return { error: 'Check payment amounts' } as const
    if (amount === 0) continue
    if (method === 'CASH') {
      received = amount
      continue
    }
    if (amount > cashDue)
      return { error: 'Electronic payments exceed the bill' } as const
    payments.push({ method, amount })
    cashDue -= amount
  }
  if (received && !cashDue)
    return { error: 'No cash due. Clear cash received.' } as const
  if (received)
    payments.unshift({ method: 'CASH', amount: Math.min(received, cashDue) })
  return {
    payments,
    cashDue,
    remaining: Math.max(0, cashDue - received),
    change: Math.max(0, received - cashDue),
  }
}
