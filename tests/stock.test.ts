import { expect, it } from 'vitest'
import { quantities } from '../apps/api/src/inventory/stock'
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
