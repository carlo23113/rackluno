import { calculateTender } from '../apps/web/app/utils/pos'
import { displayClock } from '../apps/web/app/utils/displayClock'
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
  expect(() => quote({ ...timeline, hourly: -1 }, at(5400))).toThrow()
  expect(() => quote({ ...timeline, hourly: 100.5 }, at(5400))).toThrow()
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

it('rounds active minutes and hours up after grace and applies the minimum before discount', () => {
  const play = {
    startedAt: at(0),
    stoppedAt: null,
    pauses: [],
    hourly: 6000,
    discountPercent: 10,
  }
  expect(
    quote(
      {
        ...play,
        pricing: { rounding: 'MINUTE', minimum: 1000, graceMinutes: 2 },
      },
      at(120),
    ).fee,
  ).toBe(900)
  expect(
    quote(
      { ...play, pricing: { rounding: 'MINUTE', graceMinutes: 2 } },
      at(180.001),
    ).fee,
  ).toBe(180)
  expect(quote({ ...play, pricing: { rounding: 'HOUR' } }, at(3600)).fee).toBe(
    5400,
  )
  expect(
    quote({ ...play, pricing: { rounding: 'HOUR' } }, at(3600.001)).fee,
  ).toBe(10800)
})

it('charges a fixed package, deducts overtime grace and pauses, and discounts the whole charge', async () => {
  const { startPricing, breakdown } = await import('@rackluno/billing')
  const price = startPricing(
    {
      overtime: true,
      graceMinutes: 5,
      overtimeHourly: 12000,
      packages: [{ name: 'Hour', minutes: 60, price: 9000 }],
    },
    20000,
    at(0),
    undefined,
    'Hour',
  )
  const play = {
    ...price,
    startedAt: at(0),
    stoppedAt: null,
    pauses: [],
    discountPercent: 10,
  }
  expect(quote(play, at(60)).fee).toBe(8100)
  expect(quote(play, at(3900)).fee).toBe(8100)
  expect(quote(play, at(4200)).fee).toBe(9000)
  const paused = {
    ...play,
    pauses: [{ startedAt: at(3900), endedAt: at(4050) }],
  }
  expect(breakdown(paused, at(4200))).toMatchObject({
    fee: 8550,
    discount: 950,
    overtimeMs: 150000,
  })
  expect(quote({ ...play, stoppedAt: at(4200) }, at(9000)).fee).toBe(9000)
})

it('selects Manila happy hour at start with half-open boundaries and preserves package prices', async () => {
  const { startPricing } = await import('@rackluno/billing')
  const rules = {
    happyHour: { days: [4], startMinute: 480, endMinute: 540, hourly: 10000 },
    packages: [{ name: 'Hour', minutes: 60, price: 7000 }],
  }
  const early = startPricing(rules, 20000, at(0), 60)
  expect(early.hourly).toBe(10000)
  expect(startPricing(rules, 20000, at(3600), 60).hourly).toBe(20000)
  expect(
    quote({ ...early, startedAt: at(0), stoppedAt: null, pauses: [] }, at(3600))
      .fee,
  ).toBe(10000)
  const pack = startPricing(rules, 20000, at(0), undefined, 'Hour')
  expect(
    quote({ ...pack, startedAt: at(0), stoppedAt: null, pauses: [] }, at(3600))
      .fee,
  ).toBe(7000)
  expect(() =>
    startPricing(rules, 20000, at(0), undefined, 'Missing'),
  ).toThrow()
})

it('charges explicitly extended package time and keeps legacy sessions unchanged', async () => {
  const { startPricing } = await import('@rackluno/billing')
  const initial = startPricing(
    { packages: [{ name: 'Hour', minutes: 60, price: 10000 }] },
    20000,
    at(0),
    undefined,
    'Hour',
  )
  const play = {
    ...initial,
    plannedEnd: at(5400),
    startedAt: at(0),
    stoppedAt: null,
    pauses: [],
  }
  expect(quote(play, at(6000)).fee).toBe(20000)
  expect(quote({ ...timeline, pricing: {} }, at(5400)).fee).toBe(25000)
})

it('ticks public table clocks without counting pauses or extending a fixed deadline', () => {
  const table = {
    name: 'Table 1',
    room: 'Main',
    status: 'Playing' as const,
    endsAt: 10500,
    activeMs: 4000,
    overtime: false,
  }
  expect(displayClock(table, 10000, 300)).toMatchObject({
    activeMs: 4300,
    remaining: 200,
  })
  expect(
    displayClock({ ...table, status: 'Paused' }, 10000, 300),
  ).toMatchObject({ activeMs: 4000, remaining: 200 })
  expect(displayClock(table, 10000, 800)).toMatchObject({
    activeMs: 4500,
    status: 'Finishing',
  })
  expect(displayClock({ ...table, overtime: true }, 10000, 800)).toMatchObject({
    activeMs: 4800,
    status: 'Overtime',
    remaining: -300,
  })
  expect(displayClock({ ...table, endsAt: null }, 10000, 800)).toMatchObject({
    activeMs: 4800,
    status: 'Playing',
    remaining: null,
  })
})

const emptyTender = { CASH: '', GCASH: '', MAYA: '', CARD: '' }
it('returns change in centavos and settles only the cash retained', () => {
  expect(calculateTender(7025, { ...emptyTender, CASH: '100' })).toEqual({
    cashDue: 7025,
    remaining: 0,
    change: 2975,
    payments: [{ method: 'CASH', amount: 7025 }],
  })
  const split = calculateTender(7025, {
    CASH: '100',
    GCASH: '10',
    MAYA: '5.25',
    CARD: '5',
  })
  expect(split.change).toBe(5000)
  expect(split.cashDue).toBe(5000)
  expect(balances(7025, split.payments!)).toBe(true)
})
it('keeps short payments outstanding and accepts exact or zero bills', () => {
  expect(calculateTender(100, { ...emptyTender, CASH: '0.99' })).toMatchObject({
    remaining: 1,
    change: 0,
  })
  expect(calculateTender(100, { ...emptyTender, CASH: '1' })).toMatchObject({
    remaining: 0,
    change: 0,
  })
  expect(calculateTender(0, emptyTender).payments).toEqual([])
})
it('rejects invalid amounts and never converts electronic payments to cash change', () => {
  for (const CASH of ['-1', '1.005', '1e3', 'NaN', '99999999999999999'])
    expect(calculateTender(100, { ...emptyTender, CASH }).error).toBeTruthy()
  expect(
    calculateTender(100, { ...emptyTender, CARD: '1.01' }).error,
  ).toBeTruthy()
  expect(
    calculateTender(100, { ...emptyTender, MAYA: '1', CASH: '1' }).error,
  ).toBeTruthy()
})
