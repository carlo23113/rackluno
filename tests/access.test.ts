import { evaluateAccess } from '../apps/api/src/subscriptions/policy'
import {
  nextMonthlyDate,
  nextYearlyDate,
} from '../apps/api/src/platform/renewal'
import { expect, it } from 'vitest'
import { branchScope } from '../apps/api/src/branches/access'
import {
  receiptDetails,
  saveStoreSettings,
  changePassword,
  resetPassword,
  assignment,
  auditQuery,
  yearlyTotal,
  savePlan,
  rolePermissions,
  effectivePermissions,
} from '@rackluno/shared'

it('inherits receipt defaults field by field and rejects invalid store profiles', () => {
  const profile = {
    settingsVersion: 0,
    name: 'Club',
    phone: '+63 900 123 4567',
    address: 'Main Road',
    contactEmail: 'shop@example.com',
    receiptFooter: 'Thank you',
  }
  const input = { scope: 'business', profile, reason: 'New location' }
  expect(saveStoreSettings.safeParse(input).success).toBe(true)
  for (const changes of [
    { name: ' ' },
    { phone: 'bad' },
    { contactEmail: 'invalid' },
    { pricing: {} },
    { settingsVersion: -1 },
    { receiptFooter: 'a'.repeat(161) },
  ]) {
    expect(
      saveStoreSettings.safeParse({
        ...input,
        profile: { ...profile, ...changes },
      }).success,
    ).toBe(false)
  }
  expect(
    receiptDetails(profile, {
      address: 'South',
      phone: '',
      contactEmail: '',
      openingHours: 'Daily',
      receiptFooter: '',
    }),
  ).toEqual({
    businessName: 'Club',
    address: 'South',
    phone: profile.phone,
    contactEmail: profile.contactEmail,
    receiptFooter: 'Thank you',
    openingHours: 'Daily',
  })
})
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
it('keeps product management independent of register administration', () => {
  for (const role of ['OWNER', 'MANAGER'] as const)
    expect(rolePermissions(role)).toContain('PRODUCTS')
  for (const role of ['CASHIER', 'STAFF', 'CUSTOMER'] as const)
    expect(rolePermissions(role)).not.toContain('PRODUCTS')
  expect(
    effectivePermissions({
      role: 'STAFF',
      customPermissions: true,
      permissions: ['PRODUCTS'],
    }),
  ).toEqual(['PRODUCTS'])
})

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

it('prices yearly terms with one centavo rounding and clips leap days', () => {
  expect(nextYearlyDate('2028-02-29')).toBe('2029-02-28')
  expect(yearlyTotal({ yearlyPrice: 110005, discount: 10 })).toBe(99005)
  expect(yearlyTotal({ yearlyPrice: 12345, discount: 100 })).toBe(0)
  const input = {
    name: 'Custom',
    monthlyPrice: 0,
    yearlyPrice: 0,
    discount: 0,
    features: [],
    branchLimit: null,
    tableLimit: null,
    reason: 'Test',
  }
  expect(savePlan.safeParse(input).success).toBe(true)
  for (const change of [
    { discount: 101 },
    { branchLimit: 0 },
    { features: ['INVALID'] },
    { monthlyPrice: 1.5 },
  ])
    expect(savePlan.safeParse({ ...input, ...change }).success).toBe(false)
})

const terms = {
  subscriptionStatus: 'ACTIVE',
  planId: 'plan',
  nextBill: '2026-12-31',
  graceDays: 2,
  invoices: [],
}
const after = new Date('2026-12-31T16:00:00Z')
it.each(['PAUSED', 'CANCELLED', 'UNASSIGNED'])(
  'denies %s even during grace',
  (subscriptionStatus) => {
    expect(
      evaluateAccess({ ...terms, subscriptionStatus }, after).allowed,
    ).toBe(false)
  },
)
it('ends trials at Manila midnight and requires an assigned plan', () => {
  const trial = { ...terms, subscriptionStatus: 'TRIAL' }
  expect(evaluateAccess(trial, new Date(after.getTime() - 1)).allowed).toBe(
    true,
  )
  expect(evaluateAccess(trial, after).state).toBe('EXPIRED')
  expect(evaluateAccess({ ...terms, planId: null }, after).state).toBe(
    'UNASSIGNED',
  )
})
it('uses the earliest unpaid renewal and includes the entire final grace day', () => {
  expect(evaluateAccess(terms, after)).toEqual({
    allowed: true,
    state: 'GRACE',
    through: '2027-01-02',
  })
  expect(evaluateAccess(terms, new Date('2027-01-02T15:59:59Z')).allowed).toBe(
    true,
  )
  expect(evaluateAccess(terms, new Date('2027-01-02T16:00:00Z')).state).toBe(
    'EXPIRED',
  )
  const invoice = { due: '2026-12-20', status: 'OPEN', requestedPlanId: null }
  expect(evaluateAccess({ ...terms, invoices: [invoice] }, after).state).toBe(
    'OVERDUE',
  )
  expect(
    evaluateAccess(
      { ...terms, invoices: [{ ...invoice, status: 'PAID' }] },
      after,
    ).state,
  ).toBe('GRACE')
})

it('validates reset credentials and keeps the sign-in policy for existing passwords', () => {
  expect(
    changePassword.safeParse({
      currentPassword: 'existing',
      newPassword: 'x'.repeat(16),
    }).success,
  ).toBe(true)
  expect(
    changePassword.safeParse({
      currentPassword: 'existing',
      newPassword: 'x'.repeat(15),
    }).success,
  ).toBe(false)
  expect(
    resetPassword.safeParse({ token: 'bad link', newPassword: 'x'.repeat(16) })
      .success,
  ).toBe(false)
  expect(
    resetPassword.safeParse({
      token: 'a'.repeat(64),
      newPassword: 'x'.repeat(257),
    }).success,
  ).toBe(false)
})

it('requires explicit audit grants and complete, ordered audit filters', () => {
  expect(rolePermissions('OWNER')).toContain('AUDIT')
  for (const role of ['MANAGER', 'CASHIER', 'STAFF', 'CUSTOMER'] as const)
    expect(rolePermissions(role)).not.toContain('AUDIT')
  for (const query of [
    { from: '2026-02-30' },
    { from: '2026-01-02', to: '2026-01-01' },
    { beforeId: crypto.randomUUID() },
    { scope: 'all' },
    { businessId: crypto.randomUUID() },
    { search: 'a'.repeat(161) },
  ])
    expect(auditQuery.safeParse(query).success).toBe(false)
})
