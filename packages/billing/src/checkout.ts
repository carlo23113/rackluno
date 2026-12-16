export function itemTotal(
  lines: ReadonlyArray<{ price: number; quantity: number }>,
) {
  return lines.reduce((sum, line) => {
    const total = sum + line.price * line.quantity
    if (!Number.isSafeInteger(total))
      throw new RangeError('Order exceeds supported amount')
    return total
  }, 0)
}

export function balances(
  total: number,
  payments: ReadonlyArray<{ method: string; amount: number }>,
) {
  if (!Number.isSafeInteger(total) || total < 0) return false
  const seen = new Set<string>()
  let due = total
  for (const p of payments) {
    if (
      seen.has(p.method) ||
      !Number.isSafeInteger(p.amount) ||
      p.amount <= 0 ||
      p.amount > due
    )
      return false
    seen.add(p.method)
    due -= p.amount
  }
  return due === 0
}
