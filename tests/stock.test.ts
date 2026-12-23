import { expect, it } from 'vitest'
import { quantities, stockAlert } from '../apps/api/src/inventory/stock'
import { inventoryCommand } from '@rackluno/shared'

it('groups sold units by item independently of the number of order lines', () => {
  expect([
    ...quantities([
      { itemId: 'tea', quantity: 1 },
      { itemId: 'water', quantity: 2 },
      { itemId: 'tea', quantity: 4 },
    ]),
  ]).toEqual([
    ['tea', 5],
    ['water', 2],
  ])
  expect(quantities([]).size).toBe(0)
})
it('requires signed whole units and a reason', () => {
  const base = {
    action: 'adjust',
    itemId: crypto.randomUUID(),
    requestId: crypto.randomUUID(),
    reason: 'Breakage',
    delta: -2,
  }
  expect(inventoryCommand.safeParse(base).success).toBe(true)
  for (const override of [
    { delta: 0 },
    { delta: 0.2 },
    { reason: ' ' },
    { actorId: crypto.randomUUID() },
  ])
    expect(inventoryCommand.safeParse({ ...base, ...override }).success).toBe(
      false,
    )
})

it('alerts at the inclusive available threshold and distinguishes unavailable stock', () => {
  const product = {
    archived: false,
    lowStockThreshold: 5,
    onHand: 8,
    reserved: 3,
    available: 5,
  }
  expect(stockAlert(product)).toBe('Low stock')
  expect(stockAlert({ ...product, lowStockThreshold: 4 })).toBeNull()
  expect(stockAlert({ ...product, archived: true })).toBeNull()
  expect(
    stockAlert({ ...product, reserved: 8, available: 0, lowStockThreshold: 0 }),
  ).toBe('Fully reserved')
  expect(stockAlert({ ...product, onHand: 0, reserved: 0, available: 0 })).toBe(
    'Out of stock',
  )
  expect(stockAlert({ ...product, onHand: 1, available: 0 })).toBe('Shortage')
})
it('validates supplier contact details and rejects client-provided scope', () => {
  const cmd = {
    action: 'addSupplier',
    name: '  Beverage Co  ',
    reason: 'New supplier',
  }
  expect(inventoryCommand.parse(cmd)).toMatchObject({
    name: 'Beverage Co',
    phone: '',
  })
  for (const invalid of [
    { name: ' ' },
    { email: 'invalid' },
    { notes: 'x'.repeat(501) },
    { reason: '' },
    { branchId: crypto.randomUUID() },
  ]) {
    expect(inventoryCommand.safeParse({ ...cmd, ...invalid }).success).toBe(
      false,
    )
  }
})
