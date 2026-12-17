import { it, expect } from 'vitest'
import {
  endAfter,
  memberFee,
  feeAt,
  quote,
  balances,
  itemTotal,
} from '@rackluno/billing'
const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1) + seconds * 1000)
const timeline = {
  startedAt: at(0),
  stoppedAt: null,
  hourly: 20000,
  pauses: [{ startedAt: at(1800), endedAt: at(2700) }],
}
it('charges ₱250 for 90 minutes including a 15 minute break', () => {
  expect(quote(timeline, at(5400))).toEqual({ activeMs: 4500000, fee: 25000 })
})
it('freezes paused and stopped clocks', () => {
  expect(
    quote(
      { ...timeline, pauses: [{ startedAt: at(1800), endedAt: null }] },
      at(6000),
    ).fee,
  ).toBe(10000)
  expect(quote({ ...timeline, stoppedAt: at(5400) }, at(8000)).fee).toBe(25000)
})
it('counts whole seconds after combining intervals and rounds half up once', () => {
  expect(feeAt(1799, 1000)).toBe(0)
  expect(feeAt(1800, 1000)).toBe(1)
  expect(feeAt(20000, 999)).toBe(0)
  expect(
    quote(
      {
        ...timeline,
        hourly: 1800,
        pauses: [
          { startedAt: at(0.8), endedAt: at(2) },
          { startedAt: at(3), endedAt: at(4) },
        ],
      },
      at(4.2),
    ),
  ).toEqual({ activeMs: 2000, fee: 1 })
})
it('rejects invalid rates and reversed time', () => {
  expect(() => feeAt(-1, 1000)).toThrow()
  expect(() => quote(timeline, at(2000))).toThrow()
})

it('settles the reference bill with exact split tender', () => {
  const total =
    quote(timeline, at(5400)).fee + itemTotal([{ price: 3500, quantity: 2 }])
  expect(total).toBe(32000)
  expect(
    balances(total, [
      { method: 'CASH', amount: 20000 },
      { method: 'GCASH', amount: 12000 },
    ]),
  ).toBe(true)
})
it('rejects duplicate, fractional, negative and unbalanced tenders', () => {
  for (const amount of [0, -1, 99.5, 99, 101])
    expect(balances(100, [{ method: 'CARD', amount }])).toBe(false)
  expect(
    balances(100, [
      { method: 'CASH', amount: 50 },
      { method: 'CASH', amount: 50 },
    ]),
  ).toBe(false)
  expect(balances(0, [])).toBe(true)
})
it('applies one half-up discount to active play and leaves products unchanged', () => {
  const play = { ...timeline, discountPercent: 10 }
  const stopped = quote(play, at(5400))
  expect(stopped.fee).toBe(22500)
  expect(stopped.fee + itemTotal([{ price: 3500, quantity: 2 }])).toBe(29500)
  expect(memberFee(105, 10)).toBe(94)
  expect(memberFee(105, 0)).toBe(105)
  expect(memberFee(105, 100)).toBe(0)
  expect(() => memberFee(105, 101)).toThrow()
})

it('caps a 3:12 PM start at 4:12 PM without rounding to the calendar grid', () => {
  const startedAt = new Date('2026-12-17T15:12:00+08:00')
  const plannedEnd = endAfter(startedAt, 60)
  expect(plannedEnd.toISOString()).toBe('2026-12-17T08:12:00.000Z')
  const session = { ...timeline, startedAt, plannedEnd, pauses: [] }
  expect(quote(session, endAfter(startedAt, 100))).toEqual({
    activeMs: 3600000,
    fee: 20000,
  })
  expect(
    quote(
      {
        ...session,
        pauses: [{ startedAt: endAfter(startedAt, 45), endedAt: null }],
      },
      endAfter(startedAt, 100),
    ),
  ).toEqual({ activeMs: 2700000, fee: 15000 })
  expect(
    quote(
      { ...session, plannedEnd: endAfter(plannedEnd, 30) },
      endAfter(startedAt, 100),
    ).fee,
  ).toBe(30000)
  expect(() => endAfter(startedAt, 0)).toThrow()
})
