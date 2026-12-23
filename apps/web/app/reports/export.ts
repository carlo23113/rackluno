import type { DailyClosing, Report } from '@rackluno/shared'
import { methodNames, localStamp } from '../utils/pos'

export type Snapshot = Report | DailyClosing
export type Cell =
  | string
  | number
  | null
  | { value: number; format: 'amount' | 'percent' | 'hours' }
export interface Section {
  title: string
  columns: string[]
  rows: Cell[][]
}
const money = (cents: number): Cell => ({
  value: cents / 100,
  format: 'amount',
})
const hours = (ms: number): Cell => ({ value: ms / 3600000, format: 'hours' })
const occupancy = (bps: number | null): Cell =>
  bps === null ? null : { value: bps / 10000, format: 'percent' }

function overview(data: Report): Section[] {
  return [
    {
      title: 'Trends',
      columns: [
        'From',
        'Through',
        'Gross',
        'Refunds',
        'Net sales',
        'Product costs',
        'Expenses',
        'Est. profit',
        'Occupancy',
      ],
      rows: data.trend.map((t) => [
        t.start,
        t.end,
        money(t.gross),
        money(t.returned),
        money(t.net),
        money(t.productCost),
        money(t.expenses),
        money(t.profit),
        occupancy(t.occupancyBps),
      ]),
    },
    {
      title: 'Branches',
      columns: [
        'Branch',
        'Net sales',
        'Table fees',
        'Products',
        'Product costs',
        'Expenses',
        'Est. profit',
        'Occupancy',
      ],
      rows: data.branches.map((b) => [
        b.branch,
        money(b.net),
        money(b.tableRevenue),
        money(b.productRevenue),
        money(b.productCost),
        money(b.expenses),
        money(b.profit),
        occupancy(b.occupancyBps),
      ]),
    },
    {
      title: 'Table revenue',
      columns: ['Table at checkout', 'Branch', 'Sales', 'Refunds', 'Net fees'],
      rows: data.tables.map((t) => [
        t.name,
        t.branch,
        t.sales,
        t.refunds,
        money(t.net),
      ]),
    },
    {
      title: 'Products',
      columns: [
        'Product',
        'Branch',
        'Net units',
        'Net sales',
        'Product costs',
        'Gross profit',
        'Fallback units',
      ],
      rows: data.products.map((p) => [
        p.name,
        p.branch,
        p.units,
        money(p.net),
        money(p.cost),
        money(p.grossProfit),
        p.fallbackUnits,
      ]),
    },
    {
      title: 'Employee activity',
      columns: [
        'Employee',
        'Starts',
        'Orders',
        'Sales',
        'Voids',
        'Refunds',
        'Adjustments',
        'Expenses',
      ],
      rows: data.employees.map((e) => [
        e.email,
        e.starts,
        e.orders,
        e.sales,
        e.voids,
        e.refunds,
        e.adjustments,
        e.expenses,
      ]),
    },
    {
      title: 'Table use',
      columns: ['Manila hour', 'Active hours'],
      rows: data.hours.map((h) => [
        String(h.hour).padStart(2, '0') + ':00',
        hours(h.activeMs),
      ]),
    },
  ]
}

function closing(data: DailyClosing): Section[] {
  const { cash } = data
  return [
    {
      title: 'Cash reconciliation',
      columns: ['Measure', 'Value'],
      rows: [
        ['Cutoff (exclusive)', localStamp(data.cutoff)],
        ['Unsettled sessions', data.unsettled],
        ['Pending drawers', cash.pending],
        ['Drawers with variance', cash.discrepancies],
        ['Cash vs shifts', money(cash.difference)],
        ['Expected across all drawers', money(cash.expected)],
        ['Expected in closed drawers', money(cash.closedExpected)],
        ['Counted in closed drawers', money(cash.counted)],
        ['Closed drawer variance', money(cash.variance)],
      ],
    },
    {
      title: 'Drawers',
      columns: [
        'Cashier',
        'Opened',
        'Closed',
        'Opening',
        'Prior net',
        'Cash sales',
        'Cash refunds',
        'Expected',
        'Counted',
        'Variance',
      ],
      rows: data.drawers.map((d) => [
        d.cashier,
        localStamp(d.openedAt),
        d.closedAt ? localStamp(d.closedAt) : 'Open at cutoff',
        money(d.opening),
        money(d.priorNet),
        money(d.cashSales),
        money(d.cashRefunds),
        money(d.expected),
        d.counted === null ? null : money(d.counted),
        d.variance === null ? null : money(d.variance),
      ]),
    },
  ]
}

export function exportReport(data: Snapshot, business: string) {
  const { totals: t, reconciliation: r } = data
  const daily = 'date' in data
  const period = daily ? data.date : data.query.from + ' to ' + data.query.to
  const branch = daily
    ? data.branch
    : data.query.branchId
      ? data.branches[0]?.branch
      : 'All accessible branches'
  const title = daily ? 'Daily sales closing' : 'Business overview'
  const review =
    r.mismatches ||
    r.itemDifference ||
    r.difference ||
    (daily &&
      (data.cash.pending ||
        data.cash.discrepancies ||
        data.cash.difference ||
        data.unsettled))
  const summary: Section = {
    title: 'Summary',
    columns: ['Measure', 'Value'],
    rows: [
      ['Business', business],
      ['Scope', branch ?? 'Selected branch'],
      ['Period', period],
      ['Interval', daily ? 'daily' : data.query.interval],
      ['Generated (Manila)', localStamp(data.generatedAt)],
      [
        'Reconciliation',
        review ? 'Review required' : 'No discrepancies flagged',
      ],
      ['Sales', t.sales],
      ['Refunds', t.refunds],
      ['Gross sales', money(t.gross)],
      ['Returned', money(t.returned)],
      ['Net sales', money(t.net)],
      ['Table fees', money(t.tableRevenue)],
      ['Product sales', money(t.productRevenue)],
      ['Expenses', money(t.expenses)],
      ['Product costs', money(t.productCost)],
      ['Recorded costs', money(t.recordedCost)],
      ['Estimated costs', money(t.estimatedCost)],
      ['Net units without recorded cost', t.fallbackUnits],
      [
        'Fallback rate',
        { value: daily ? 0 : data.query.costPercent / 100, format: 'percent' },
      ],
      ['Estimated profit', money(t.profit)],
      ['Net payments', money(r.paymentNet)],
      ['Payments vs sales', money(r.difference)],
      ['Items and fees vs sales', money(r.itemDifference)],
      ['Receipts with discrepancies', r.mismatches],
    ],
  }
  if (!daily)
    summary.rows.push(
      ['Occupancy', occupancy(data.totals.occupancyBps)],
      ['Active hours', hours(data.totals.activeMs)],
      ['Capacity hours', hours(data.totals.capacityMs)],
    )
  const sections: Section[] = [
    summary,
    {
      title: 'Payments',
      columns: ['Method', 'Gross', 'Refunds', 'Net'],
      rows: data.payments.map((p) => [
        methodNames[p.method],
        money(p.gross),
        money(p.returned),
        money(p.net),
      ]),
    },
    {
      title: 'Expenses',
      columns: ['Category', 'Entries', 'Amount'],
      rows: data.categories.map((c) => [c.name, c.count, money(c.amount)]),
    },
    ...(daily ? closing(data) : overview(data)),
  ]
  const scope = (branch || 'branch')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .slice(0, 50)
  return {
    title,
    sections,
    caption: [business, branch, period, 'PHP', 'Manila time'].join(' · '),
    filename: [
      'RackLuno',
      daily ? 'closing' : 'overview',
      scope,
      period.replaceAll(' ', '-'),
      daily ? 'daily' : data.query.interval,
    ].join('-'),
  }
}
export type ExportReport = ReturnType<typeof exportReport>
