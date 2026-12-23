import type { DailyClosing } from '@rackluno/shared'

type CashReceipt = { payments: { amount: bigint }[] }
type Shift = {
  id: string
  cashier: { user: { email: string } }
  openedAt: Date
  closedAt: Date | null
  counted: bigint | null
  opening: bigint
  sales: (CashReceipt & { issuedAt: Date })[]
  refunds: (CashReceipt & { refundedAt: Date | null })[]
}

// A drawer may span midnight. Prior cash affects its expected count but never
// contributes to the selected day's receipts. Exclude counts after the cutoff.
export function reconcileDrawers(
  shifts: Shift[],
  start: Date,
  end: Date,
  netCash: number,
) {
  const cash = {
    expected: 0,
    counted: 0,
    closedExpected: 0,
    variance: 0,
    pending: 0,
    discrepancies: 0,
    difference: netCash,
  }
  const drawers: DailyClosing['drawers'] = shifts.map((shift) => {
    let priorNet = 0n,
      sales = 0n,
      refunds = 0n
    for (const sale of shift.sales) {
      if (sale.issuedAt >= end) continue
      for (const payment of sale.payments) {
        if (sale.issuedAt < start) priorNet += payment.amount
        else sales += payment.amount
      }
    }
    for (const refund of shift.refunds) {
      if (!refund.refundedAt || refund.refundedAt >= end) continue
      for (const payment of refund.payments) {
        if (refund.refundedAt < start) priorNet -= payment.amount
        else refunds += payment.amount
      }
    }
    const closedAt =
      shift.closedAt && shift.closedAt < end
        ? shift.closedAt.toISOString()
        : null
    const counted =
      closedAt && shift.counted !== null ? Number(shift.counted) : null
    const expected = Number(shift.opening + priorNet + sales - refunds)
    const variance = counted === null ? null : counted - expected
    cash.difference -= Number(sales - refunds)
    cash.expected += expected
    if (counted === null) cash.pending++
    else {
      cash.closedExpected += expected
      cash.counted += counted
      cash.variance += counted - expected
      if (counted !== expected) cash.discrepancies++
    }
    return {
      id: shift.id,
      cashier: shift.cashier.user.email,
      openedAt: shift.openedAt.toISOString(),
      closedAt,
      opening: Number(shift.opening),
      priorNet: Number(priorNet),
      cashSales: Number(sales),
      cashRefunds: Number(refunds),
      expected,
      counted,
      variance,
    }
  })
  return { cash, drawers }
}
