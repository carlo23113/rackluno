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
