import { exportReport } from '../apps/web/app/reports/export'
import { reconcileDrawers } from '../apps/api/src/reports/closing'
import { forActiveHours } from '../apps/api/src/reports/period'
import { expect, it } from 'vitest'
import { reportQuery } from '@rackluno/shared'
import { summarize, type ReportData } from '../apps/api/src/reports/summary'

const branchId = crypto.randomUUID()
const tableId = crypto.randomUUID()
const query = reportQuery.parse({
  from: '2025-08-31',
  to: '2025-09-02',
  interval: 'daily',
  costPercent: '50',
})
const now = new Date('2025-09-02T12:00:00+08:00')
function fixture(): ReportData {
  return {
    branches: [
      { id: branchId, name: 'Hall', tables: [{ id: tableId, name: 'One' }] },
    ],
    plays: [],
    activity: [],
    expenses: [
      {
        branchId,
        category: 'Rent',
        amount: 100n,
        spentOn: new Date('2025-09-01'),
      },
    ],
    receipts: [
      {
        branchId,
        issuedAt: new Date('2025-08-31T15:59:59Z'),
        refundedAt: new Date('2025-08-31T16:00:00Z'),
        total: 301n,
        fee: 200n,
        counterItems: [],
        session: {
          tableId,
          finalFee: 200n,
          items: [
            {
              itemId: crypto.randomUUID(),
              name: 'Tea',
              price: 101,
              purchaseCost: null,
              quantity: 1,
            },
          ],
        },
        payments: [{ method: 'CASH', amount: 301n }],
      },
    ],
  }
}
it('reverses revenue and rounded product costs only on the Manila refund day', () => {
  const data = fixture()
  const result = summarize(query, now, data)
  expect(result.trend).toMatchObject([
    { net: 301, profit: 250, productCost: 51 },
    { net: -301, profit: -350, productCost: -51 },
    { net: 0, profit: 0 },
  ])
  expect(result.totals).toMatchObject({
    gross: 301,
    returned: 301,
    net: 0,
    profit: -100,
  })
  const refund = summarize({ ...query, from: '2025-09-01' }, now, data)
  expect(refund.products).toMatchObject([{ units: -1, net: -101 }])
  expect(refund.reconciliation).toEqual({
    paymentNet: -301,
    difference: 0,
    itemDifference: 0,
    mismatches: 0,
  })
  expect(summarize({ ...query, to: query.from }, now, data).totals.net).toBe(
    301,
  )
})
it.each(['weekly', 'monthly'] as const)(
  'clips partial %s buckets and includes zero days',
  (interval) => {
    const result = summarize({ ...query, interval }, now, fixture())
    expect(result.trend).toMatchObject([
      { start: query.from, end: query.from, net: 301 },
      { start: '2025-09-01', end: query.to, net: -301 },
    ])
  },
)
it('clips open sessions and pauses to elapsed capacity and splits active time by hour', () => {
  const data = fixture()
  const at = (time: string) => new Date('2025-09-02T' + time + ':00+08:00')
  data.plays = [
    {
      branchId,
      startedAt: new Date('2025-09-01'),
      stoppedAt: null,
      pauses: [
        { startedAt: at('00:30'), endedAt: at('10:15') },
        { startedAt: at('11:45'), endedAt: null },
      ],
    },
  ]
  const r = summarize({ ...query, from: query.to }, now, data)
  expect(r.totals).toMatchObject({
    activeMs: 7200000,
    capacityMs: 43200000,
    occupancyBps: 1667,
  })
  expect(
    r.hours.filter((h) => h.activeMs).map((h) => [h.hour, h.activeMs]),
  ).toEqual([
    [0, 1800000],
    [10, 2700000],
    [11, 2700000],
  ])
})
it('flags receipt discrepancies even if a refund cancels the aggregate difference', () => {
  const data = fixture()
  data.receipts[0]!.payments[0]!.amount = 300n
  expect(summarize(query, now, data).reconciliation).toMatchObject({
    mismatches: 1,
    difference: 0,
  })
  data.receipts[0]!.payments[0]!.amount = 301n
  data.receipts[0]!.session!.items = []
  expect(
    summarize({ ...query, to: query.from }, now, data).reconciliation,
  ).toMatchObject({ mismatches: 1, itemDifference: -101 })
})
it('rejects invalid, reversed or oversized ranges and invalid assumptions', () => {
  for (const patch of [
    { from: '2025-02-29' },
    { to: '2025-01-01' },
    { from: '2024-09-01' },
    { costPercent: 101 },
    { costPercent: 0.5 },
    { businessId: branchId },
  ]) {
    expect(reportQuery.safeParse({ ...query, ...patch }).success).toBe(false)
  }
})

it('counts overtime occupancy past a package deadline while excluding pauses', () => {
  const start = new Date('2026-12-18T00:00:00Z')
  let total = 0
  forActiveHours(
    {
      branchId,
      startedAt: start,
      plannedEnd: new Date(start.getTime() + 3600000),
      stoppedAt: null,
      overtime: true,
      pauses: [
        {
          startedAt: new Date(start.getTime() + 3600000),
          endedAt: new Date(start.getTime() + 4200000),
        },
      ],
    },
    start.getTime(),
    start.getTime() + 7200000,
    (_at, _hour, ms) => {
      total += ms
    },
  )
  expect(total).toBe(6600000)
})

it('keeps recorded costs and zero costs separate from rounded estimates across refunds', () => {
  const data = fixture()
  const receipt = data.receipts[0]!
  const items = receipt.session!.items
  // Two missing prices of 101 centavos cost 101 together at 50%, not 102.
  items.push(
    { ...items[0]!, itemId: crypto.randomUUID() },
    { ...items[0]!, itemId: crypto.randomUUID(), purchaseCost: 0 },
    {
      ...items[0]!,
      itemId: crypto.randomUUID(),
      quantity: 2,
      purchaseCost: 125,
    },
  )
  receipt.total = 705n
  receipt.payments[0]!.amount = 705n
  const sale = summarize({ ...query, to: query.from }, now, data)
  expect(sale.totals).toMatchObject({
    recordedCost: 250,
    estimatedCost: 101,
    productCost: 351,
    profit: 354,
    fallbackUnits: 2,
  })
  expect(sale.products.reduce((total, p) => total + p.cost, 0)).toBe(351)
  expect(
    sale.products.find((p) => p.id === items[3]!.itemId)?.grossProfit,
  ).toBe(-48)
  expect(
    sale.products.find((p) => p.id === items[2]!.itemId)?.grossProfit,
  ).toBe(101)
  const refund = summarize({ ...query, from: '2025-09-01' }, now, data)
  expect(refund.totals).toMatchObject({
    productCost: -351,
    recordedCost: -250,
    estimatedCost: -101,
    profit: -454,
  })
  expect(summarize(query, now, data).totals.profit).toBe(-100)
  expect(
    summarize({ ...query, costPercent: 0, to: query.from }, now, data).totals
      .productCost,
  ).toBe(250)
})

const start = new Date('2026-06-01T00:00:00+08:00')
const end = new Date('2026-06-02T00:00:00+08:00')
const overnight = {
  id: crypto.randomUUID(),
  cashier: { user: { email: 'test@rackluno.test' } },
  openedAt: new Date(start.getTime() - 60000),
  closedAt: end,
  opening: 2000n,
  counted: 9999n,
  sales: [
    { issuedAt: new Date(start.getTime() - 1), payments: [{ amount: 500n }] },
    { issuedAt: start, payments: [{ amount: 1000n }] },
    { issuedAt: end, payments: [{ amount: 5000n }] },
  ],
  refunds: [
    { refundedAt: new Date(end.getTime() - 1), payments: [{ amount: 300n }] },
  ],
}
it('carries prior cash into overnight drawers and excludes subsequent counts and sales', () => {
  const { drawers, cash } = reconcileDrawers([overnight], start, end, 700)
  expect(drawers[0]).toMatchObject({
    cashSales: 1000,
    cashRefunds: 300,
    priorNet: 500,
    expected: 3200,
    counted: null,
    closedAt: null,
    variance: null,
  })
  expect(cash).toMatchObject({
    counted: 0,
    closedExpected: 0,
    expected: 3200,
    difference: 0,
    pending: 1,
  })
})
it('flags offsetting variances separately and checks cash against payment totals', () => {
  const closedAt = new Date(end.getTime() - 1)
  const { cash } = reconcileDrawers(
    [
      { ...overnight, closedAt, counted: 3100n },
      { ...overnight, id: crypto.randomUUID(), closedAt, counted: 3300n },
    ],
    start,
    end,
    1450,
  )
  expect(cash).toEqual({
    expected: 6400,
    counted: 6400,
    closedExpected: 6400,
    pending: 0,
    variance: 0,
    discrepancies: 2,
    difference: 50,
  })
})

it('exports signed PHP amounts, percentages and every trend row from the snapshot', () => {
  const data = summarize(query, now, fixture())
  const file = exportReport(data, 'Sample')
  expect(file.filename).toContain('2025-08-31-to-2025-09-02-daily')
  const trends = file.sections.find((s) => s.title === 'Trends')!
  expect(trends.rows).toHaveLength(3)
  expect(trends.rows.map((row) => row[4])).toEqual(
    [3.01, -3.01, 0].map((value) => ({ format: 'amount', value })),
  )
  expect(file.sections[0]?.rows).toContainEqual([
    'Fallback rate',
    { format: 'percent', value: 0.5 },
  ])
  for (const section of file.sections)
    for (const row of section.rows)
      expect(row).toHaveLength(section.columns.length)
})

it('exports pending drawers without turning missing counts or variances into zero', () => {
  const data = summarize(query, now, fixture())
  const file = exportReport(
    {
      ...data,
      ...reconcileDrawers([overnight], start, end, 700),
      branchId,
      branch: 'East / West',
      date: '2026-06-01',
      cutoff: end.toISOString(),
      unsettled: 0,
    },
    'Sample',
  )
  expect(file.filename).not.toContain('/')
  expect(file.sections[0]?.rows).toContainEqual([
    'Reconciliation',
    'Review required',
  ])
  expect(
    file.sections.find((s) => s.title === 'Drawers')?.rows[0]?.slice(-3),
  ).toEqual([{ format: 'amount', value: 32 }, null, null])
})
