import { nextMonthlyDate } from '../apps/api/src/platform/renewal'
import { expect, it } from 'vitest'
import { branchScope } from '../apps/api/src/branches/access'
import { assignment } from '@rackluno/shared'

it('scopes ownership to one business', () => {
  expect(branchScope('a', 'u', 'OWNER')).toEqual({ businessId: 'a' })
})
it.each(['MANAGER', 'CASHIER', 'STAFF'] as const)(
  'requires assignment for %s',
  (role) => {
    expect(branchScope('a', 'u', role)).toEqual({
      businessId: 'a',
      assignments: { some: { businessId: 'a', userId: 'u' } },
    })
  },
)
it('rejects extra role input', () => {
  expect(
    assignment.safeParse({
      userId: crypto.randomUUID(),
      reason: 'test',
      role: 'OWNER',
    }).success,
  ).toBe(false)
})

it.each([
  ['2026-01-31', '2026-02-28'],
  ['2028-01-30', '2028-02-29'],
  ['2028-02-29', '2028-03-31'],
  ['2026-12-15', '2027-01-15'],
])('renews monthly subscriptions from %s to %s', (due, next) => {
  expect(nextMonthlyDate(due)).toBe(next)
})
