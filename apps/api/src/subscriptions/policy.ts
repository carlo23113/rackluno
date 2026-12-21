import type { BillingAccess } from '@rackluno/shared'
import { localDate, midnight } from '../reports/period'

type Terms = {
  planId: string | null
  nextBill: string | null
  subscriptionStatus: string
  graceDays: number
  invoices: { status: string; due: string; requestedPlanId: string | null }[]
}

export function evaluateAccess(terms: Terms, now: Date): BillingAccess {
  const { subscriptionStatus, planId, nextBill, graceDays } = terms
  const denied = (
    state: BillingAccess['state'],
    through: string | null = null,
  ) => ({ state, allowed: false, through })
  if (subscriptionStatus === 'PAUSED' || subscriptionStatus === 'CANCELLED')
    return denied(subscriptionStatus)
  if (!planId || !nextBill || !['ACTIVE', 'TRIAL'].includes(subscriptionStatus))
    return denied('UNASSIGNED')
  const today = localDate(now.getTime())
  if (subscriptionStatus === 'TRIAL')
    return today <= nextBill
      ? { state: 'TRIAL', allowed: true, through: nextBill }
      : denied('EXPIRED', nextBill)
  // An earlier unpaid invoice still counts if the next billing date was moved.
  const unpaid = terms.invoices.filter(
    (i) => i.status === 'OPEN' && !i.requestedPlanId && i.due <= nextBill,
  )
  const due = unpaid.reduce(
    (date, i) => (i.due < date ? i.due : date),
    nextBill,
  )
  if (today <= due) return { state: 'ACTIVE', allowed: true, through: due }
  const through = localDate(midnight(due) + graceDays * 86400000)
  if (today <= through) return { state: 'GRACE', allowed: true, through }
  return denied(unpaid.length ? 'OVERDUE' : 'EXPIRED', through)
}
