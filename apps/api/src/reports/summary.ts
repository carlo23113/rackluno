import { itemTotal } from '@rackluno/billing'
import {
  report,
  tender,
  type Report,
  type ReportQuery,
  type Tender,
} from '@rackluno/shared'
import { forActiveHours, localDate, periods, type Play } from './period'

type Totals = Report['totals']
type ProductLine = {
  itemId: string
  name: string
  quantity: number
  price: number
  purchaseCost: number | null
}

// Round the missing-cost subtotal once per receipt. Differences between running
// totals allocate each rounding cent to one line, including on later refunds.
function costLines(items: ProductLine[], percent: number) {
  let recorded = 0
  let estimated = 0
  let fallbackUnits = 0
  let subtotal = 0n
  const lines = items.map((item) => {
    if (item.purchaseCost !== null) {
      const cost = item.quantity * item.purchaseCost
      recorded += cost
      return { item, cost }
    }
    fallbackUnits += item.quantity
    subtotal += BigInt(item.price) * BigInt(item.quantity)
    const rounded = Number((subtotal * BigInt(percent) + 50n) / 100n)
    const cost = rounded - estimated
    estimated = rounded
    return { item, cost }
  })
  return { lines, recorded, estimated, fallbackUnits }
}
export interface ReportData {
  branches: {
    id: string
    name: string
    tables: { id: string; name: string }[]
  }[]
  plays: Play[]
  receipts: {
    branchId: string
    issuedAt: Date
    refundedAt: Date | null
    total: bigint
    fee: bigint
    session: {
      tableId: string
      finalFee: bigint | null
      items: ProductLine[]
    } | null
    counterItems: ProductLine[]
    payments: { method: Tender; amount: bigint }[]
  }[]
  expenses: {
    branchId: string
    category: string
    amount: bigint
    spentOn: Date
  }[]
  activity: { email: string; action: string; count: number }[]
}

function empty(capacityMs: number): Totals {
  return {
    sales: 0,
    refunds: 0,
    gross: 0,
    returned: 0,
    net: 0,
    tableRevenue: 0,
    productRevenue: 0,
    expenses: 0,
    productCost: 0,
    recordedCost: 0,
    estimatedCost: 0,
    fallbackUnits: 0,
    profit: 0,
    activeMs: 0,
    capacityMs,
    occupancyBps: null,
  }
}
function finalize(t: Totals) {
  t.net = t.gross - t.returned
  t.profit = t.net - t.expenses - t.productCost
  if (t.capacityMs)
    t.occupancyBps = Math.round((t.activeMs / t.capacityMs) * 10000)
}

function employees(activity: ReportData['activity']) {
  const staff = new Map<string, Report['employees'][number]>()
  const fields = {
    FLOOR_START: 'starts',
    POS_ORDER: 'orders',
    POS_BASKET: 'orders',
    POS_COUNTER: 'sales',
    POS_CHECKOUT: 'sales',
    POS_VOID: 'voids',
    POS_REFUND: 'refunds',
    STOCK_ADJUST: 'adjustments',
    EXPENSE_CREATE: 'expenses',
  } as const
  for (const { email, action, count } of activity) {
    if (!Object.hasOwn(fields, action)) continue
    const row = staff.get(email) ?? {
      email,
      starts: 0,
      orders: 0,
      sales: 0,
      voids: 0,
      refunds: 0,
      adjustments: 0,
      expenses: 0,
    }
    row[fields[action as keyof typeof fields]] += count
    staff.set(email, row)
  }
  return [...staff.values()].sort(
    (a, b) => b.sales - a.sales || a.email.localeCompare(b.email),
  )
}

export function summarize(
  query: ReportQuery,
  now: Date,
  data: ReportData,
): Report {
  const { start, end, slices, index } = periods(query, now)
  const tables = new Map<string, Report['tables'][number]>()
  const products = new Map<string, Report['products'][number]>()
  const categories = new Map<string, Report['categories'][number]>()
  const branches = new Map<string, Report['branches'][number]>()
  const payments = tender.options.map((method) => ({
    method,
    gross: 0,
    returned: 0,
    net: 0,
  }))
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, activeMs: 0 }))
  for (const b of data.branches) {
    const info = { branchId: b.id, branch: b.name }
    branches.set(b.id, { ...info, ...empty(b.tables.length * (end - start)) })
    for (const t of b.tables)
      tables.set(t.id, { ...info, ...t, sales: 0, refunds: 0, net: 0 })
  }
  const totals = empty(tables.size * (end - start))
  const trend = slices.map(({ start, end, duration }) => ({
    start,
    end,
    ...empty(duration * tables.size),
  }))
  const buckets = (branchId: string, date: string) => [
    totals,
    branches.get(branchId)!,
    trend[index(date)]!,
  ]
  for (const play of data.plays) {
    forActiveHours(play, start, end, (at, hour, ms) => {
      hours[hour]!.activeMs += ms
      for (const t of buckets(play.branchId, localDate(at))) t.activeMs += ms
    })
  }
  for (const expense of data.expenses) {
    const date = expense.spentOn.toISOString().slice(0, 10)
    if (date < query.from || date > query.to) continue
    const amount = Number(expense.amount)
    for (const t of buckets(expense.branchId, date)) t.expenses += amount
    const row = categories.get(expense.category) ?? {
      name: expense.category,
      count: 0,
      amount: 0,
    }
    row.count++
    row.amount += amount
    categories.set(row.name, row)
  }
  let mismatches = 0
  for (const sale of data.receipts) {
    const table = sale.session ? tables.get(sale.session.tableId) : undefined
    const items = sale.session?.items ?? sale.counterItems
    const gross = Number(sale.total)
    const fee = Number(sale.fee)
    const goods = itemTotal(items)
    const costs = costLines(items, query.costPercent)
    const paid = sale.payments.reduce((sum, p) => sum + p.amount, 0n)
    // Compare each receipt independently, even when discrepancies cancel in aggregate.
    const mismatch =
      paid !== sale.total ||
      fee + goods !== gross ||
      (sale.session ? sale.session.finalFee : 0n) !== sale.fee
    let included = false
    for (const kind of ['sales', 'refunds'] as const) {
      const stamp = (
        kind === 'sales' ? sale.issuedAt : sale.refundedAt
      )?.getTime()
      if (stamp === undefined || stamp < start || stamp >= end) continue
      included = true
      const sign = kind === 'sales' ? 1 : -1
      const column = kind === 'sales' ? 'gross' : 'returned'
      for (const t of buckets(sale.branchId, localDate(stamp))) {
        t[kind]++
        t[column] += gross
        t.tableRevenue += sign * fee
        t.productRevenue += sign * goods
        t.recordedCost += sign * costs.recorded
        t.estimatedCost += sign * costs.estimated
        t.fallbackUnits += sign * costs.fallbackUnits
        t.productCost += sign * (costs.recorded + costs.estimated)
      }
      if (table) {
        table[kind]++
        table.net += sign * fee
      }
      for (const { item, cost } of costs.lines) {
        const row = products.get(item.itemId) ?? {
          id: item.itemId,
          branchId: sale.branchId,
          branch: branches.get(sale.branchId)!.branch,
          name: item.name,
          units: 0,
          cost: 0,
          grossProfit: 0,
          fallbackUnits: 0,
          net: 0,
        }
        row.units += sign * item.quantity
        row.net += sign * item.quantity * item.price
        row.cost += sign * cost
        row.grossProfit = row.net - row.cost
        if (item.purchaseCost === null)
          row.fallbackUnits += sign * item.quantity
        products.set(row.id, row)
      }
      for (const p of sale.payments) {
        const row = payments.find((x) => x.method === p.method)!
        row[column] += Number(p.amount)
        row.net += sign * Number(p.amount)
      }
    }
    if (included && mismatch) mismatches++
  }
  for (const t of [totals, ...trend, ...branches.values()]) finalize(t)
  const paymentNet = payments.reduce((sum, p) => sum + p.net, 0)
  return report.parse({
    generatedAt: now.toISOString(),
    query,
    totals,
    trend,
    hours,
    payments,
    branches: [...branches.values()].sort((a, b) => b.net - a.net),
    tables: [...tables.values()].sort((a, b) => b.net - a.net),
    products: [...products.values()].sort(
      (a, b) => b.units - a.units || b.net - a.net,
    ),
    categories: [...categories.values()].sort((a, b) => b.amount - a.amount),
    employees: employees(data.activity),
    reconciliation: {
      paymentNet,
      difference: paymentNet - totals.net,
      itemDifference: totals.tableRevenue + totals.productRevenue - totals.net,
      mismatches,
    },
  })
}
