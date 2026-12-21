// Billing dates are Manila calendar dates. UTC arithmetic avoids host time zones.
export function nextMonthlyDate(due: string) {
  const date = new Date(due + 'T00:00:00Z')
  const day = date.getUTCDate()
  const last = new Date(date)
  last.setUTCMonth(date.getUTCMonth() + 1, 0)
  const endOfMonth = day === last.getUTCDate()
  last.setUTCMonth(last.getUTCMonth() + 2, 0)
  if (!endOfMonth) last.setUTCDate(Math.min(day, last.getUTCDate()))
  return last.toISOString().split('T')[0]!
}
