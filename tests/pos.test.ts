import { beforeAll, afterAll, expect, it } from 'vitest'
import { PrismaClient } from '@rackluno/database'
import {
  report,
  dailyClosing,
  inventory,
  recorded,
  floorSnapshot,
  register,
  posResult,
  receipt,
  receiptHistory,
  type Branch,
  type FloorTable,
} from '@rackluno/shared'
import { login, send, type Login } from './client'

const db = new PrismaClient()
let manager: Login
let owner: Login, cashier: Login, other: Login, staff: Login
let local: Branch, foreign: Branch
const root = (b: Branch) => '/businesses/' + b.businessId + '/branches/' + b.id
const post = (body: object, u = cashier, b = local) =>
  send(root(b) + '/pos', u.token, body)
const get = async (u = cashier, b = local) =>
  register.parse(await (await send(root(b) + '/pos', u.token)).json())
const floor = async (id: string, b = local, u = cashier) =>
  floorSnapshot
    .parse(await (await send(root(b) + '/floor', u.token)).json())
    .tables.find((t) => t.id === id)!
const target = (t: FloorTable) => ({
  sessionId: t.play!.id,
  tableId: t.id,
  version: t.version,
})
const scope = (b: Branch) => ({ businessId: b.businessId, branchId: b.id })
const reason = 'Test correction'
const at = (minutes: number) => new Date(Date.UTC(2025, 0, 1, 0, minutes))
async function table(b = local) {
  return db.floorTable.create({
    data: {
      ...scope(b),
      name: crypto.randomUUID(),
      category: 'Test',
      hourly: 20000,
    },
  })
}
async function fixture(b = local) {
  const t = await table(b)
  const play = await db.playSession.create({
    data: { ...scope(b), tableId: t.id, hourly: t.hourly, startedAt: at(0) },
  })
  await db.playPause.createMany({
    data: [
      { ...scope(b), sessionId: play.id, startedAt: at(30), endedAt: at(45) },
      { ...scope(b), sessionId: play.id, startedAt: at(90) },
    ],
  })
  return t.id
}
beforeAll(async () => {
  ;[owner, cashier, other, staff] = await Promise.all([
    login('owner'),
    login('cashier'),
    login('other'),
    login('staff'),
  ])
  manager = await login('manager')
  const businessId = cashier.rows.find((b) => b.name === 'Makati')!.businessId
  const user = await db.user.findUniqueOrThrow({
    where: { email: 'cashier@rackluno.test' },
  })
  local = await db.branch.create({
    data: { businessId, name: 'POS ' + crypto.randomUUID() },
  })
  await db.assignment.create({ data: { ...scope(local), userId: user.id } })
  expect(
    (
      await post(
        { action: 'menu', name: 'Iced tea', price: 3500, openingStock: 5 },
        owner,
      )
    ).status,
  ).toBe(200)
  foreign = other.rows.find((b) => b.name === 'Cebu')!
})
afterAll(async () => {
  await db.$disconnect()
})

const today = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Manila',
}).format(new Date())
const reports = (business: Login, day = today) =>
  business.path +
  '/reports?from=' +
  day +
  '&to=' +
  day +
  '&interval=daily&costPercent=30'
async function readReport(actor: Login, b: Branch, day = today) {
  const response = await send(
    reports(actor, day) + '&branchId=' + b.id,
    actor.token,
  )
  expect(response.status).toBe(200)
  return report.parse(await response.json())
}
const closingPath = (b: Branch, date = today) =>
  owner.path + '/reports/closing?branchId=' + b.id + '&date=' + date
it('restricts daily closing to authorized branches and valid Manila dates', async () => {
  for (const [b, user] of [
    [foreign, owner],
    [local, cashier],
    [local, manager],
    [local, other],
  ] as const)
    expect((await send(closingPath(b), user.token)).status).toBe(403)
  expect(
    (await send(closingPath(local, '2099-01-01'), owner.token)).status,
  ).toBe(400)
  expect(
    (await send(closingPath(local, '2025-02-30'), owner.token)).status,
  ).toBe(400)
  const empty = await send(
    closingPath(manager.rows[0]!, '2000-01-01'),
    manager.token,
  )
  expect(empty.status).toBe(200)
  expect(dailyClosing.parse(await empty.json())).toMatchObject({
    drawers: [],
    totals: { net: 0 },
    cash: { pending: 0, variance: 0 },
  })
})
it('limits reports to the business and assigned manager branches', async () => {
  for (const [path, user] of [
    [reports(owner), other],
    [reports(owner), cashier],
    [reports(other), staff],
    [reports(owner) + '&branchId=' + foreign.id, owner],
    [reports(manager) + '&branchId=' + local.id, manager],
  ] as const) {
    expect((await send(path, user.token)).status).toBe(403)
  }
  expect((await send(reports(owner, '2099-01-01'), owner.token)).status).toBe(
    400,
  )
  const summary = report.parse(
    await (await send(reports(manager), manager.token)).json(),
  )
  expect(summary.branches.map((b) => b.branchId).sort()).toEqual(
    manager.rows.map((b) => b.id).sort(),
  )
  expect(
    summary.tables.every((t) => manager.rows.some((b) => b.id === t.branchId)),
  ).toBe(true)
})

it('restricts ordering, voids and settlement across tenants and roles', async () => {
  const unassigned = owner.rows.find((b) => b.name === 'Pasig')!
  expect((await send(root(unassigned) + '/pos', cashier.token)).status).toBe(
    403,
  )
  expect(
    (await post({ action: 'open', opening: 0 }, cashier, unassigned)).status,
  ).toBe(403)
  const id = await fixture(foreign)
  const t = await floor(id, foreign, staff)
  const menu = (await get(staff, foreign)).menu[0]!
  const order = { action: 'order', ...target(t), quantity: 1, itemId: menu.id }
  expect((await post(order, owner, foreign)).status).toBe(403)
  expect((await post(order, owner)).status).toBe(404)
  expect(
    (
      await post(
        { ...order, itemId: (await get()).menu[0]!.id },
        staff,
        foreign,
      )
    ).status,
  ).toBe(404)
  expect((await post({ ...order, price: 1 }, staff, foreign)).status).toBe(400)
  expect((await post(order, staff, foreign)).status).toBe(200)
  expect((await post(order, staff, foreign)).status).toBe(409)
  expect((await get(staff, foreign)).menu[0]!.reserved).toBe(menu.reserved + 1)
  const changed = await floor(id, foreign, staff)
  const line = changed.play!.items[0]!
  const voidLine = {
    action: 'void',
    ...target(changed),
    lineId: line.id,
    reason,
  }
  expect((await post(voidLine, staff, foreign)).status).toBe(403)
  expect(
    (await post({ ...voidLine, reason: '  ' }, other, foreign)).status,
  ).toBe(400)
  expect((await post(voidLine, other, foreign)).status).toBe(200)
  expect((await floor(id, foreign, staff)).play!.items).toEqual([])
  expect((await get(staff, foreign)).menu[0]).toEqual(menu)
  expect(
    (await post({ action: 'open', opening: 0 }, staff, foreign)).status,
  ).toBe(403)
  expect(
    (
      await post(
        {
          action: 'checkout',
          ...target(changed),
          shiftId: crypto.randomUUID(),
          checkoutKey: crypto.randomUUID(),
          payments: [],
        },
        staff,
        foreign,
      )
    ).status,
  ).toBe(403)
  await expect(
    db.orderLine.create({
      data: {
        ...scope(foreign),
        sessionId: t.play!.id,
        itemId: (await get()).menu[0]!.id,
        name: 'Invalid',
        price: 1,
        quantity: 1,
      },
    }),
  ).rejects.toMatchObject({ code: 'P2003' })
})

async function history(user: Login, query: string, b = local) {
  const response = await send(root(b) + '/pos/receipts?' + query, user.token)
  expect(response.status).toBe(200)
  return receiptHistory.parse(await response.json())
}

it('settles ₱320 once across concurrent requests, reprints, reconciles and refunds once', async () => {
  const id = await fixture()
  const item = (await get()).menu.find((m) => m.name === 'Iced tea')!
  const t = await floor(id)
  expect(
    (
      await post({
        action: 'order',
        ...target(t),
        itemId: item.id,
        quantity: 2,
      })
    ).status,
  ).toBe(200)
  const dest = await table()
  const move = {
    action: 'transfer',
    ...target(await floor(id)),
    destinationId: dest.id,
    destinationVersion: 0,
    reason,
  }
  expect((await send(root(local) + '/floor', cashier.token, move)).status).toBe(
    204,
  )
  const moved = await floor(dest.id)
  expect(moved.play!.items[0]!.quantity).toBe(2)
  expect((await get()).menu.find((m) => m.id === item.id)).toMatchObject({
    onHand: 5,
    reserved: 2,
    available: 3,
  })
  expect(
    (
      await send(root(local) + '/floor', cashier.token, {
        action: 'stop',
        ...target(moved),
        reason,
      })
    ).status,
  ).toBe(204)
  const stopped = await floor(dest.id)
  expect(
    (
      await post({
        action: 'order',
        ...target(stopped),
        itemId: item.id,
        quantity: 1,
      })
    ).status,
  ).toBe(409)
  expect(
    (
      await post({
        action: 'void',
        ...target(stopped),
        lineId: stopped.play!.items[0]!.id,
        reason,
      })
    ).status,
  ).toBe(403)
  expect((await post({ action: 'open', opening: 5000 })).status).toBe(200)
  expect((await post({ action: 'open', opening: 0 })).status).toBe(409)
  const shiftId = (await get()).shift!.id
  const payments = [
    { method: 'CASH', amount: 20000 },
    { method: 'GCASH', amount: 12000 },
  ]
  const sale = {
    action: 'checkout',
    ...target(stopped),
    shiftId,
    checkoutKey: crypto.randomUUID(),
    payments,
  }
  expect(
    (await post({ action: 'close', shiftId, counted: 0 }, owner)).status,
  ).toBe(409)
  expect((await post(sale, owner)).status).toBe(409)
  expect((await post({ ...sale, payments: payments.slice(1) })).status).toBe(
    400,
  )
  expect(
    (
      await post({
        ...sale,
        payments: [{ method: 'CARD', amount: 32000, source: 'GATEWAY' }],
      })
    ).status,
  ).toBe(400)
  expect(await db.receipt.count({ where: { sessionId: sale.sessionId } })).toBe(
    0,
  )
  expect((await get()).menu.find((m) => m.id === item.id)?.onHand).toBe(5)
  const responses = await Promise.all([post(sale), post(sale)])
  const results = await Promise.all(
    responses.map(async (r) => {
      expect(r.status).toBe(200)
      return posResult.parse(await r.json()).receipt!
    }),
  )
  const saved = results[0]!
  expect(saved).toEqual(results[1])
  expect((await get()).menu.find((m) => m.id === item.id)?.onHand).toBe(3)
  expect(
    await db.stockMovement.findMany({ where: { receiptId: saved.id } }),
  ).toMatchObject([{ kind: 'SALE', delta: -2, balance: 3 }])
  expect(saved).toMatchObject({
    fee: 25000,
    total: 32000,
    tableName: dest.name,
    activeMs: 4500000,
    payments: payments.map((p) => ({ ...p, source: 'MANUAL' })),
  })
  expect((await floor(dest.id)).play).toBeNull()
  expect(await db.receipt.count({ where: { sessionId: sale.sessionId } })).toBe(
    1,
  )
  expect(await db.payment.count({ where: { receiptId: saved.id } })).toBe(2)
  expect(
    await db.audit.count({
      where: { action: 'POS_CHECKOUT', targetId: saved.id },
    }),
  ).toBe(1)
  expect(
    (await post({ ...sale, payments: [{ method: 'CARD', amount: 32000 }] }))
      .status,
  ).toBe(409)
  expect(
    (await post({ ...sale, checkoutKey: crypto.randomUUID() })).status,
  ).toBe(404)
  const lookup = 'kind=table&search=' + saved.id.slice(0, 16).toUpperCase()
  expect(
    (await history(cashier, lookup + '&status=paid&method=GCASH')).receipts,
  ).toMatchObject([{ id: saved.id, total: 32000, methods: ['CASH', 'GCASH'] }])
  expect((await history(owner, lookup + '&method=CARD')).receipts).toEqual([])
  expect((await history(other, lookup, foreign)).receipts).toEqual([])
  const readPath = '/pos/receipts/' + saved.id
  expect(
    receipt.parse(
      await (await send(root(local) + readPath, cashier.token)).json(),
    ),
  ).toEqual(saved)
  expect((await send(root(foreign) + readPath, other.token)).status).toBe(404)
  expect(
    (await post({ action: 'close', shiftId, counted: 24900 })).status,
  ).toBe(200)
  expect((await get()).shift).toMatchObject({ expected: 25000, variance: -100 })
  expect((await post(sale)).status).toBe(200)
  expect((await get()).menu.find((m) => m.id === item.id)?.onHand).toBe(3)
  const closing = dailyClosing.parse(
    await (await send(closingPath(local), owner.token)).json(),
  )
  expect(closing.totals).toMatchObject({
    gross: 32000,
    net: 32000,
    productRevenue: 7000,
    tableRevenue: 25000,
  })
  expect(closing.drawers.find((d) => d.id === shiftId)).toMatchObject({
    cashSales: 20000,
    cashRefunds: 0,
    expected: 25000,
    counted: 24900,
    variance: -100,
  })
  expect(closing.cash).toMatchObject({
    variance: -100,
    discrepancies: 1,
    difference: 0,
  })
  const before = await readReport(owner, local)
  expect(before.totals).toMatchObject({
    sales: 1,
    net: 32000,
    tableRevenue: 25000,
    productRevenue: 7000,
    productCost: 2100,
    profit: 29900,
  })
  expect(before.reconciliation).toEqual({
    paymentNet: 32000,
    difference: 0,
    itemDifference: 0,
    mismatches: 0,
  })
  expect(before.tables.find((t) => t.id === dest.id)?.net).toBe(25000)
  expect(before.products).toMatchObject([{ units: 2, net: 7000 }])
  expect(
    before.employees.find((e) => e.email === 'cashier@rackluno.test')?.sales,
  ).toBe(1)
  for (const p of payments)
    expect(before.payments.find((row) => row.method === p.method)?.net).toBe(
      p.amount,
    )
  const refund = { action: 'refund', receiptId: saved.id, shiftId, reason }
  expect((await post(refund)).status).toBe(403)
  expect((await post({ action: 'open', opening: 30000 }, owner)).status).toBe(
    200,
  )
  refund.shiftId = (await get(owner)).shift!.id
  expect((await post({ ...refund, reason: '' }, owner)).status).toBe(400)
  expect((await post(refund, owner)).status).toBe(200)
  expect(
    (await history(owner, lookup + '&status=refunded')).receipts[0]?.id,
  ).toBe(saved.id)
  expect((await history(cashier, lookup + '&status=paid')).receipts).toEqual([])
  expect((await post(refund, owner)).status).toBe(409)
  const reversed = dailyClosing.parse(
    await (await send(closingPath(local), owner.token)).json(),
  )
  expect(reversed.cash).toMatchObject({ difference: 0, pending: 1 })
  expect(reversed.drawers.find((d) => d.id === refund.shiftId)).toMatchObject({
    cashRefunds: 20000,
    counted: null,
    expected: 10000,
    variance: null,
  })
  expect(reversed.payments.find((p) => p.method === 'GCASH')).toMatchObject({
    gross: 12000,
    returned: 12000,
    net: 0,
  })
  const after = await readReport(owner, local)
  expect(after.totals).toMatchObject({
    sales: 1,
    refunds: 1,
    net: 0,
    productCost: 0,
    profit: 0,
  })
  expect(after.reconciliation).toMatchObject({ paymentNet: 0, mismatches: 0 })
  expect((await get()).menu.find((m) => m.id === item.id)?.onHand).toBe(5)
  expect(
    await db.stockMovement.count({
      where: { receiptId: saved.id, kind: 'REFUND', delta: 2 },
    }),
  ).toBe(1)
  expect((await post(sale)).status).toBe(200)
  expect((await get()).menu.find((m) => m.id === item.id)?.onHand).toBe(5)
  const summary = (await get(owner)).shift!
  expect(summary.expected).toBe(10000)
  expect(summary.totals.find((t) => t.method === 'GCASH')?.net).toBe(-12000)
  expect((await get()).shift?.expected).toBe(25000)
  expect(
    (
      await post(
        { action: 'close', shiftId: refund.shiftId, counted: 10000 },
        owner,
      )
    ).status,
  ).toBe(200)
  expect(
    await db.audit.count({
      where: { action: 'POS_REFUND', reason, targetId: saved.id },
    }),
  ).toBe(1)
})

const inventoryRequest = (body?: object, u = owner, b = local) =>
  send(root(b) + '/inventory', u.token, body)
const snapshot = async (u = owner, b = local) =>
  inventory.parse(await (await inventoryRequest(undefined, u, b)).json())
it('isolates stock, rejects negative inventory and records replayed adjustments once', async () => {
  const item = (await snapshot()).items[0]!
  const request = {
    action: 'adjust',
    requestId: crypto.randomUUID(),
    itemId: item.id,
    delta: 7,
    reason: 'Delivery',
  }
  for (const user of [cashier, manager, other]) {
    expect((await inventoryRequest(undefined, user)).status).toBe(403)
    expect((await inventoryRequest(request, user)).status).toBe(403)
  }
  expect((await inventoryRequest(request, other, foreign)).status).toBe(404)
  expect((await inventoryRequest(request, staff, foreign)).status).toBe(403)
  expect((await inventoryRequest({ ...request, reason: '  ' })).status).toBe(
    400,
  )
  const replies = await Promise.all([
    inventoryRequest(request),
    inventoryRequest(request),
  ])
  const ids = await Promise.all(
    replies.map(async (r) => recorded.parse(await r.json()).id),
  )
  expect(ids[0]).toBe(ids[1])
  expect((await inventoryRequest({ ...request, delta: 8 })).status).toBe(409)
  expect(
    (
      await inventoryRequest({
        ...request,
        requestId: crypto.randomUUID(),
        delta: -1000,
      })
    ).status,
  ).toBe(409)
  const result = await snapshot()
  expect(result.items.find((i) => i.id === item.id)?.onHand).toBe(
    item.onHand + 7,
  )
  expect(result.movements.filter((m) => m.id === ids[0])).toMatchObject([
    { delta: 7, reason: 'Delivery' },
  ])
  expect(
    await db.audit.count({
      where: { targetId: ids[0], action: 'STOCK_ADJUST' },
    }),
  ).toBe(1)
  const actor = await db.membership.findFirstOrThrow({
    where: { businessId: foreign.businessId },
  })
  await expect(
    db.stockMovement.create({
      data: {
        ...scope(foreign),
        itemId: item.id,
        actorId: actor.userId,
        delta: 2,
        balance: 2,
        reason,
        kind: 'ADJUSTMENT',
      },
    }),
  ).rejects.toMatchObject({ code: 'P2003' })
  expect(
    (
      await inventoryRequest({
        ...request,
        requestId: crypto.randomUUID(),
        delta: -1,
      })
    ).status,
  ).toBe(200)
  expect((await snapshot()).items.find((i) => i.id === item.id)?.onHand).toBe(
    item.onHand + 6,
  )
})

it('lets assigned managers record branch expenses once and preserves void history', async () => {
  const branch = manager.rows.find((b) => b.name === 'Pasig')!
  const expense = {
    action: 'expense',
    requestId: crypto.randomUUID(),
    amount: 12345,
    category: 'Utilities',
    description: 'Water bill',
    spentOn: '2026-12-16',
  }
  expect((await inventoryRequest(expense, cashier, branch)).status).toBe(403)
  expect(
    (await inventoryRequest({ ...expense, amount: 1.5 }, manager, branch))
      .status,
  ).toBe(400)
  expect(
    (
      await inventoryRequest(
        { ...expense, spentOn: '2026-02-30' },
        manager,
        branch,
      )
    ).status,
  ).toBe(400)
  const saved = recorded.parse(
    await (await inventoryRequest(expense, manager, branch)).json(),
  )
  expect(
    recorded.parse(
      await (await inventoryRequest(expense, manager, branch)).json(),
    ),
  ).toEqual(saved)
  expect(
    (await inventoryRequest({ ...expense, amount: 15 }, manager, branch))
      .status,
  ).toBe(409)
  expect(
    (await snapshot(owner, branch)).expenses.filter((e) => e.id === saved.id),
  ).toMatchObject([
    { amount: 12345, spentOn: expense.spentOn, actor: 'manager@rackluno.test' },
  ])
  expect(
    (await snapshot(other, foreign)).expenses.some((e) => e.id === saved.id),
  ).toBe(false)
  const withExpense = await readReport(manager, branch, expense.spentOn)
  const cancel = { action: 'voidExpense', expenseId: saved.id, reason }
  expect((await inventoryRequest(cancel, other, foreign)).status).toBe(404)
  expect(
    (await inventoryRequest({ ...cancel, reason: ' ' }, owner, branch)).status,
  ).toBe(400)
  expect((await inventoryRequest(cancel, owner, branch)).status).toBe(200)
  expect((await inventoryRequest(cancel, owner, branch)).status).toBe(409)
  const withoutExpense = await readReport(manager, branch, expense.spentOn)
  expect(withExpense.totals.expenses - withoutExpense.totals.expenses).toBe(
    12345,
  )
  expect(withoutExpense.totals.profit - withExpense.totals.profit).toBe(12345)
  expect(
    (await snapshot(manager, branch)).expenses.find((e) => e.id === saved.id),
  ).toMatchObject({ approver: 'owner@rackluno.test', voidReason: reason })
  expect(
    await db.audit.count({ where: { ...scope(branch), targetId: saved.id } }),
  ).toBe(2)
})

it('reserves the last unit once across tables and protects it from sales and removals', async () => {
  for (const [name, openingStock] of [
    ['Snack', 4],
    ['Juice', 1],
  ] as const)
    expect(
      (await post({ action: 'menu', name, price: 1000, openingStock }, owner))
        .status,
    ).toBe(200)
  const items = (await get()).menu
  const snack = items.find((m) => m.name === 'Snack')!
  const juice = items.find((m) => m.name === 'Juice')!
  expect(
    (
      await inventoryRequest({
        action: 'threshold',
        itemId: snack.id,
        previous: 5,
        threshold: 2,
      })
    ).status,
  ).toBe(200)
  expect(
    (await snapshot()).items.find((i) => i.id === snack.id)?.alert,
  ).toBeNull()
  expect((await post({ action: 'open', opening: 0 })).status).toBe(200)
  const shiftId = (await get()).shift!.id
  const basket = [
    { itemId: snack.id, quantity: 2 },
    { itemId: juice.id, quantity: 1 },
  ]
  const tables = await Promise.all([fixture(), fixture()])
  const orders = await Promise.all(
    tables.map(async (id) => ({
      action: 'basket',
      ...target(await floor(id)),
      items: basket,
    })),
  )
  const results = await Promise.all(orders.map((order) => post(order)))
  expect(results.map((r) => r.status).sort()).toEqual([200, 409])
  const winner = orders[results.findIndex((r) => r.status === 200)]!
  const failed = orders[results.findIndex((r) => r.status === 409)]!
  expect((await floor(failed.tableId)).play!.items).toHaveLength(0)
  const current = await snapshot()
  expect(current.items.find((i) => i.id === juice.id)).toMatchObject({
    alert: 'Fully reserved',
    onHand: 1,
    reserved: 1,
    available: 0,
  })
  expect(current.items.find((i) => i.id === snack.id)).toMatchObject({
    alert: 'Low stock',
    onHand: 4,
    reserved: 2,
    available: 2,
  })
  expect(
    (
      await inventoryRequest({
        action: 'adjust',
        requestId: crypto.randomUUID(),
        itemId: juice.id,
        delta: -1,
        reason,
      })
    ).status,
  ).toBe(409)
  async function stop(id: string) {
    expect(
      (
        await send(root(local) + '/floor', cashier.token, {
          ...target(await floor(id)),
          action: 'stop',
          reason,
        })
      ).status,
    ).toBe(204)
    return {
      action: 'checkout',
      ...target(await floor(id)),
      shiftId,
      checkoutKey: crypto.randomUUID(),
      payments: [{ method: 'CASH', amount: 28000 }],
    }
  }
  const sale = await stop(winner.tableId)
  expect(
    (
      await post({
        action: 'counter',
        items: basket,
        shiftId,
        checkoutKey: crypto.randomUUID(),
        payments: [{ method: 'CASH', amount: 3000 }],
      })
    ).status,
  ).toBe(409)
  expect((await post({ ...sale, payments: [] })).status).toBe(400)
  expect((await get()).menu.find((i) => i.id === juice.id)).toMatchObject({
    onHand: 1,
    reserved: 1,
    available: 0,
  })
  expect(await db.receipt.count({ where: { shiftId } })).toBe(0)
  expect((await post(sale)).status).toBe(200)
  expect(await db.receipt.count({ where: { shiftId } })).toBe(1)
  expect(await db.payment.count({ where: { receipt: { shiftId } } })).toBe(1)
  expect(
    await db.stockMovement.count({
      where: { receipt: { shiftId }, kind: 'SALE' },
    }),
  ).toBe(2)
  const balances = (await get()).menu
  expect(balances.find((m) => m.id === snack.id)?.onHand).toBe(2)
  expect(balances.find((m) => m.id === juice.id)).toMatchObject({
    onHand: 0,
    reserved: 0,
    available: 0,
  })
  expect(
    (
      await inventoryRequest({
        action: 'adjust',
        itemId: juice.id,
        delta: 1,
        requestId: crypto.randomUUID(),
        reason,
      })
    ).status,
  ).toBe(200)
  expect((await post(failed)).status).toBe(200)
  expect((await post(await stop(failed.tableId))).status).toBe(200)
  expect((await get()).menu.find((m) => m.id === snack.id)?.onHand).toBe(0)
  expect(
    (await post({ action: 'close', shiftId, counted: 56000 })).status,
  ).toBe(200)
})

it('protects both legacy bills if their combined orders exceed stock', async () => {
  const name = 'Legacy drink'
  expect(
    (await post({ action: 'menu', name, price: 1000, openingStock: 1 }, owner))
      .status,
  ).toBe(200)
  const drink = (await get()).menu.find((m) => m.name === name)!
  const first = await fixture()
  const second = await fixture()
  for (const id of [first, second]) {
    const t = await floor(id)
    await db.orderLine.create({
      data: {
        ...scope(local),
        sessionId: t.play!.id,
        itemId: drink.id,
        name,
        price: drink.price,
        quantity: 1,
      },
    })
  }
  expect((await get()).menu.find((m) => m.id === drink.id)).toMatchObject({
    onHand: 1,
    reserved: 2,
    available: 0,
  })
  expect((await post({ action: 'open', opening: 0 })).status).toBe(200)
  const shiftId = (await get()).shift!.id
  expect(
    (
      await send(root(local) + '/floor', cashier.token, {
        action: 'stop',
        ...target(await floor(first)),
        reason,
      })
    ).status,
  ).toBe(204)
  const sale = {
    action: 'checkout',
    ...target(await floor(first)),
    shiftId,
    checkoutKey: crypto.randomUUID(),
    payments: [{ method: 'CASH', amount: 26000 }],
  }
  expect((await post(sale)).status).toBe(409)
  expect(await db.receipt.count({ where: { shiftId } })).toBe(0)
  expect((await floor(first)).play?.status).toBe('Awaiting settlement')
  const otherBill = await floor(second)
  expect(
    (
      await post(
        {
          action: 'void',
          ...target(otherBill),
          lineId: otherBill.play!.items[0]!.id,
          reason,
        },
        owner,
      )
    ).status,
  ).toBe(200)
  expect((await post(sale)).status).toBe(200)
  expect((await get()).menu.find((m) => m.id === drink.id)).toMatchObject({
    onHand: 0,
    reserved: 0,
    available: 0,
  })
  expect(
    (await post({ action: 'close', shiftId, counted: 26000 })).status,
  ).toBe(200)
})

it('refunds a receipt that predates tracking without inventing stock', async () => {
  const branch = await db.branch.create({
    data: {
      businessId: local.businessId,
      name: 'Legacy ' + crypto.randomUUID(),
    },
  })
  const data = scope(branch)
  const ownerUser = await db.user.findUniqueOrThrow({
    where: { email: 'owner@rackluno.test' },
  })
  const shift = await db.shift.create({
    data: {
      ...data,
      userId: ownerUser.id,
      opening: 0,
      openedAt: at(0),
      closedAt: at(20),
      counted: 3500,
    },
  })
  const t = await table(branch)
  const session = await db.playSession.create({
    data: {
      ...data,
      tableId: t.id,
      hourly: 20000,
      startedAt: at(1),
      stoppedAt: at(1),
      finalFee: 0,
      settledAt: at(2),
    },
  })
  const menu = await db.menuItem.create({
    data: { ...data, name: 'Tea', price: 3500 },
  })
  await db.orderLine.create({
    data: {
      ...data,
      sessionId: session.id,
      itemId: menu.id,
      name: menu.name,
      quantity: 1,
      price: menu.price,
    },
  })
  const sale = await db.receipt.create({
    data: {
      ...data,
      sessionId: session.id,
      shiftId: shift.id,
      checkoutKey: crypto.randomUUID(),
      fingerprint: 'historical',
      issuedAt: at(2),
      branchName: branch.name,
      tableName: t.name,
      cashier: ownerUser.email,
      fee: 0,
      total: 3500,
    },
  })
  await db.payment.create({
    data: { ...data, receiptId: sale.id, amount: 3500, method: 'CASH' },
  })
  expect(
    (await post({ action: 'open', opening: 3500 }, owner, branch)).status,
  ).toBe(200)
  const shiftId = (await get(owner, branch)).shift!.id
  expect(
    (
      await post(
        { action: 'refund', receiptId: sale.id, shiftId, reason },
        owner,
        branch,
      )
    ).status,
  ).toBe(200)
  const result = await snapshot(owner, branch)
  expect(result.items[0]?.onHand).toBe(0)
  expect(result.movements).toEqual([])
  expect((await get(owner, branch)).shift?.expected).toBe(0)
})

it('settles counter carts once, isolates products, reconciles and reverses stock without a table', async () => {
  const branch = await db.branch.create({
    data: {
      businessId: local.businessId,
      name: 'Counter ' + crypto.randomUUID(),
      address: 'Market Road',
      receiptFooter: 'See you soon',
    },
  })
  const run = (cmd: object) => post(cmd, owner, branch)
  for (const [name, price] of [
    ['Tea', 3500],
    ['Water', 2500],
  ] as const)
    expect(
      (
        await run({
          action: 'menu',
          name,
          price,
          purchaseCost: name === 'Tea' ? 1205 : null,
          openingStock: 3,
        })
      ).status,
    ).toBe(200)
  await run({ action: 'open', opening: 0 })
  const state = await get(owner, branch)
  const items = state.menu.map((m) => ({ itemId: m.id, quantity: 1 }))
  const shiftId = state.shift!.id
  const cmd = {
    action: 'counter',
    items,
    shiftId,
    checkoutKey: crypto.randomUUID(),
    payments: [
      { method: 'CASH', amount: 2500 },
      { method: 'GCASH', amount: 3500 },
    ],
  }
  const foreignItem = (await get(other, foreign)).menu[0]!
  expect(
    (
      await run({
        ...cmd,
        items: [items[0], { itemId: foreignItem.id, quantity: 1 }],
      })
    ).status,
  ).toBe(404)
  expect((await post(cmd, other, branch)).status).toBe(403)
  expect((await post(cmd, staff, foreign)).status).toBe(403)
  expect((await run({ ...cmd, items: [items[0], items[0]] })).status).toBe(400)
  expect(
    (await run({ ...cmd, items: [items[0], { ...items[1], quantity: 4 }] }))
      .status,
  ).toBe(409)
  expect(
    (await run({ ...cmd, payments: [{ method: 'CASH', amount: 5000 }] }))
      .status,
  ).toBe(400)
  expect((await get(owner, branch)).menu.map((m) => m.onHand)).toEqual([3, 3])
  const results = await Promise.all([run(cmd), run(cmd)])
  expect(results.map((r) => r.status)).toEqual([200, 200])
  const sales = await Promise.all(
    results.map(async (r) => posResult.parse(await r.json()).receipt!),
  )
  expect(sales[0]).toEqual(sales[1])
  expect(sales[0]?.storeDetails).toMatchObject({
    address: 'Market Road',
    receiptFooter: 'See you soon',
  })
  await db.branch.update({
    where: { id: branch.id },
    data: { address: 'Another Road', receiptFooter: '' },
  })
  const reprint = await send(
    root(branch) + '/pos/receipts/' + sales[0]!.id,
    owner.token,
  )
  const payload = await reprint.json()
  expect(JSON.stringify(payload)).not.toContain('purchaseCost')
  expect(receipt.parse(payload)).toEqual(sales[0])
  expect(sales[0]).toMatchObject({
    sessionId: null,
    fee: 0,
    total: 6000,
    items: [{ name: 'Tea' }, { name: 'Water' }],
  })
  expect(
    (await run({ ...cmd, payments: [{ method: 'CASH', amount: 6000 }] }))
      .status,
  ).toBe(409)
  const after = await get(owner, branch)
  expect(after.receipts).toHaveLength(1)
  expect(after.menu.map((m) => m.onHand)).toEqual([2, 2])
  expect(after.shift?.expected).toBe(2500)
  const tea = state.menu.find((m) => m.name === 'Tea')!
  expect(
    (
      await send(root(branch) + '/pos/products', owner.token, {
        action: 'editProduct',
        itemId: tea.id,
        name: 'Tea',
        price: 3500,
        purchaseCost: 1999,
        category: tea.category,
        thumbnail: tea.thumbnail,
        version: tea.version,
        reason,
      })
    ).status,
  ).toBe(200)
  const summary = await readReport(owner, branch)
  expect(summary.products.find((p) => p.name === 'Tea')).toMatchObject({
    cost: 1205,
    grossProfit: 2295,
    fallbackUnits: 0,
  })
  expect(summary.totals).toMatchObject({
    recordedCost: 1205,
    estimatedCost: 750,
    productCost: 1955,
    profit: 4045,
    fallbackUnits: 1,
  })
  expect(summary.totals).toMatchObject({
    sales: 1,
    net: 6000,
    tableRevenue: 0,
    productRevenue: 6000,
  })
  expect(summary.tables).toHaveLength(0)
  expect(summary.reconciliation.mismatches).toBe(0)
  expect(
    (await run({ action: 'refund', shiftId, receiptId: sales[0]!.id, reason }))
      .status,
  ).toBe(200)
  expect((await get(owner, branch)).menu.map((m) => m.onHand)).toEqual([3, 3])
  expect((await readReport(owner, branch)).totals).toMatchObject({
    net: 0,
    productCost: 0,
    profit: 0,
  })
})

it('adds the full cart to one session or leaves the bill unchanged', async () => {
  const id = await fixture(foreign)
  const t = await floor(id, foreign, other)
  const items = (await get(other, foreign)).menu
    .slice(0, 2)
    .map((m) => ({ itemId: m.id, quantity: 1 }))
  const cmd = { action: 'basket', ...target(t), items }
  expect(
    (
      await post(
        { ...cmd, items: [items[0], { ...items[1], quantity: 99 }] },
        other,
        foreign,
      )
    ).status,
  ).toBe(409)
  expect((await floor(id, foreign, other)).play!.items).toHaveLength(0)
  expect((await post(cmd, other, foreign)).status).toBe(200)
  expect((await post(cmd, other, foreign)).status).toBe(409)
  expect((await floor(id, foreign, other)).play!.items).toHaveLength(2)
})

it('isolates product edits and preserves prior orders and balances when archived', async () => {
  const path = root(local) + '/pos/products'
  const original = 'Soda ' + crypto.randomUUID()
  expect(
    (
      await post(
        {
          action: 'menu',
          name: original,
          price: 3500,
          purchaseCost: 1125,
          openingStock: 4,
        },
        owner,
      )
    ).status,
  ).toBe(200)
  const item = (await get()).menu.find((i) => i.name === original)!
  const id = await fixture()
  const t = await floor(id)
  const order = { action: 'order', ...target(t), itemId: item.id, quantity: 1 }
  expect((await post(order)).status).toBe(200)
  const edit = {
    action: 'editProduct',
    itemId: item.id,
    version: 0,
    name: 'Fresh ' + original,
    purchaseCost: 0,
    price: 4500,
    category: 'Cold drinks',
    thumbnail: 'coffee',
    reason,
  }
  const save = (command: object, user = owner) =>
    send(path, user.token, command)
  for (const u of [cashier, other, manager]) {
    expect((await send(path, u.token)).status).toBe(403)
    expect((await save(edit, u)).status).toBe(403)
  }
  expect(item.thumbnail).toBe('auto')
  for (const purchaseCost of [-1, 0.25, 100000001]) {
    expect((await save({ ...edit, purchaseCost })).status).toBe(400)
  }
  expect(
    await (await send(root(local) + '/pos', cashier.token)).text(),
  ).not.toContain('purchaseCost')
  expect(
    await (await send(root(local) + '/floor', cashier.token)).text(),
  ).not.toContain('purchaseCost')
  expect((await save({ ...edit, thumbnail: 'invalid' })).status).toBe(400)
  expect((await save({ ...edit, photo: 'invalid' })).status).toBe(400)
  const outside = (await get(other, foreign)).menu[0]!
  expect((await save({ ...edit, itemId: outside.id })).status).toBe(404)
  expect((await save(edit)).status).toBe(200)
  expect((await save(edit)).status).toBe(409)
  expect(await (await send(path, owner.token)).json()).toContainEqual(
    expect.objectContaining({ id: item.id, purchaseCost: 0 }),
  )
  expect(
    (
      await db.orderLine.findFirstOrThrow({
        where: { ...scope(local), sessionId: order.sessionId, itemId: item.id },
      })
    ).purchaseCost,
  ).toBe(1125)
  const archive = {
    action: 'archiveProduct',
    itemId: item.id,
    version: 1,
    archived: true,
    reason,
  }
  expect((await save(archive)).status).toBe(200)
  expect((await get()).menu.some((m) => m.id === item.id)).toBe(false)
  const current = await floor(id)
  expect(current.play!.items[0]).toMatchObject({ name: original, price: 3500 })
  expect((await post({ ...order, ...target(current) })).status).toBe(404)
  expect((await save({ ...archive, archived: false, version: 2 })).status).toBe(
    200,
  )
  expect((await get()).menu.find((m) => m.id === item.id)).toMatchObject({
    onHand: 4,
    category: edit.category,
    thumbnail: edit.thumbnail,
    price: 4500,
    version: 3,
  })
  expect(
    await db.audit.count({
      where: { ...scope(local), targetId: item.id, reason },
    }),
  ).toBe(3)
})

it('scopes low-stock alerts and audits threshold edits without changing balances', async () => {
  const item = await db.menuItem.create({
    data: {
      ...scope(local),
      name: 'Alert ' + crypto.randomUUID(),
      price: 1000,
      onHand: 6,
    },
  })
  const path = root(local) + '/inventory/alerts'
  const count = async () => (await (await send(path, owner.token)).json()).count
  const before = await count()
  const cmd = {
    action: 'threshold',
    itemId: item.id,
    previous: 5,
    threshold: 6,
  }
  for (const user of [cashier, manager, other]) {
    expect((await send(path, user.token)).status).toBe(403)
    expect((await inventoryRequest(cmd, user)).status).toBe(403)
  }
  expect((await inventoryRequest(cmd, other, foreign)).status).toBe(404)
  for (const threshold of [-1, 1.5, 1000001])
    expect((await inventoryRequest({ ...cmd, threshold })).status).toBe(400)
  expect((await inventoryRequest(cmd)).status).toBe(200)
  expect((await inventoryRequest(cmd)).status).toBe(200)
  expect((await inventoryRequest({ ...cmd, threshold: 7 })).status).toBe(409)
  expect(await count()).toBe(before + 1)
  expect((await snapshot()).items.find((i) => i.id === item.id)).toMatchObject({
    onHand: 6,
    lowStockThreshold: 6,
    alert: 'Low stock',
  })
  expect(
    await db.audit.count({
      where: {
        ...scope(local),
        targetId: item.id,
        action: 'STOCK_THRESHOLD_SET',
      },
    }),
  ).toBe(1)
  expect(
    (
      await inventoryRequest({
        action: 'adjust',
        delta: 1,
        itemId: item.id,
        requestId: crypto.randomUUID(),
        reason,
      })
    ).status,
  ).toBe(200)
  expect(await count()).toBe(before)
  expect(
    (await inventoryRequest({ ...cmd, threshold: 7, previous: 6 })).status,
  ).toBe(200)
  expect(await count()).toBe(before + 1)
  await db.menuItem.update({ where: { id: item.id }, data: { archived: true } })
  expect(await count()).toBe(before)
  expect((await inventoryRequest(cmd)).status).toBe(404)
})

it('scopes suppliers, preserves delivery names and rejects archived or conflicting links', async () => {
  const create = {
    action: 'addSupplier',
    name: 'Morning Tea',
    phone: '+63 2 1234',
    email: 'orders@tea.test',
    reason,
  }
  for (const user of [cashier, other, manager])
    expect((await inventoryRequest(create, user)).status).toBe(403)
  const result = await inventoryRequest(create)
  expect(result.status).toBe(200)
  const supplierId = recorded.parse(await result.json()).id
  expect(
    (await inventoryRequest({ ...create, name: ' morning tea ' })).status,
  ).toBe(409)
  const outside = await db.supplier.create({
    data: { ...scope(foreign), name: create.name },
  })
  const sibling = await db.supplier.create({
    data: { ...scope(owner.rows[0]!), name: 'Other supplier' },
  })
  const item = await db.menuItem.create({
    data: {
      ...scope(local),
      name: 'Linked tea',
      price: 1000,
      purchaseCost: 300,
    },
  })
  const link = {
    action: 'assignSupplier',
    itemId: item.id,
    supplierId,
    previous: null,
    reason,
  }
  const delivery = {
    action: 'adjust',
    itemId: item.id,
    supplierId,
    delta: 8,
    reason,
    requestId: crypto.randomUUID(),
  }
  for (const id of [sibling.id, outside.id]) {
    expect((await inventoryRequest({ ...link, supplierId: id })).status).toBe(
      404,
    )
    expect(
      (await inventoryRequest({ ...delivery, supplierId: id })).status,
    ).toBe(404)
    await expect(
      db.menuItem.update({ where: { id: item.id }, data: { supplierId: id } }),
    ).rejects.toMatchObject({ code: 'P2003' })
  }
  expect((await inventoryRequest(link)).status).toBe(200)
  expect((await inventoryRequest({ ...link, supplierId: null })).status).toBe(
    409,
  )
  expect((await inventoryRequest({ ...delivery, delta: -1 })).status).toBe(400)
  expect((await inventoryRequest(delivery)).status).toBe(200)
  expect(
    (await inventoryRequest({ ...delivery, supplierId: undefined })).status,
  ).toBe(409)
  const edit = {
    ...create,
    action: 'editSupplier',
    supplierId,
    version: 0,
    name: 'Renamed Tea',
  }
  expect((await inventoryRequest(edit)).status).toBe(200)
  expect((await inventoryRequest(edit)).status).toBe(409)
  const archive = {
    action: 'archiveSupplier',
    supplierId,
    version: 1,
    archived: true,
    reason,
  }
  expect((await inventoryRequest(archive)).status).toBe(200)
  expect(
    (await inventoryRequest({ ...delivery, requestId: crypto.randomUUID() }))
      .status,
  ).toBe(404)
  expect((await inventoryRequest(delivery)).status).toBe(200)
  const stock = await snapshot()
  expect(stock.suppliers).toEqual([
    expect.objectContaining({
      id: supplierId,
      archived: true,
      name: edit.name,
    }),
  ])
  expect(stock.movements.find((m) => m.name === item.name)?.supplierName).toBe(
    create.name,
  )
  expect(
    await db.menuItem.findUnique({ where: { id: item.id } }),
  ).toMatchObject({ supplierId, onHand: 8, purchaseCost: 300 })
  expect(
    (await inventoryRequest({ ...archive, archived: false, version: 2 }))
      .status,
  ).toBe(200)
  expect(
    (
      await inventoryRequest({
        ...link,
        supplierId: null,
        previous: supplierId,
      })
    ).status,
  ).toBe(200)
  expect(
    await db.audit.count({ where: { ...scope(local), targetId: supplierId } }),
  ).toBe(4)
})

it('restricts receipt history to the branch and selling cashier, with stable Manila date pagination', async () => {
  const path = root(local) + '/pos/receipts'
  for (const user of [manager, other]) {
    expect((await send(path, user.token)).status).toBe(403)
  }
  for (const query of [
    'beforeId=' + crypto.randomUUID(),
    'from=2025-02-29',
    'from=2025-02-01&to=2025-01-01',
    'cashierId=' + crypto.randomUUID(),
  ]) {
    expect((await send(path + '?' + query, owner.token)).status).toBe(400)
  }
  const midnight = Date.parse('2024-01-01T00:00:00+08:00')
  const operator = await db.user.findUniqueOrThrow({
    where: { email: 'owner@rackluno.test' },
  })
  const shift = await db.shift.create({
    data: {
      ...scope(local),
      userId: operator.id,
      openedAt: new Date(midnight - 60000),
      closedAt: new Date(midnight + 86460000),
      opening: 0,
      counted: 0,
    },
  })
  const fixtures = Array.from({ length: 28 }, (_, i) => ({
    ...scope(local),
    id: crypto.randomUUID(),
    shiftId: shift.id,
    checkoutKey: crypto.randomUUID(),
    fingerprint: 'test',
    branchName: local.name,
    tableName: 'Counter sale',
    cashier: 'History_1',
    fee: 0,
    total: 0,
    issuedAt: new Date(midnight + (i === 0 ? -1 : i === 27 ? 86400000 : 0)),
  }))
  await db.receipt.createMany({ data: fixtures })
  const query = 'kind=counter&from=2024-01-01&to=2024-01-01&search=history_1'
  const first = await history(owner, query)
  expect(first.more).toBe(true)
  expect(first.receipts).toHaveLength(25)
  const last = first.receipts.at(-1)!
  const second = await history(
    owner,
    query + '&before=' + last.issuedAt + '&beforeId=' + last.id,
  )
  expect(second.more).toBe(false)
  expect([...first.receipts, ...second.receipts].map((r) => r.id)).toEqual(
    fixtures
      .slice(1, -1)
      .map((r) => r.id)
      .sort()
      .reverse(),
  )
  expect((await history(owner, 'search=%25')).receipts).toEqual([])
  expect((await history(cashier, query)).receipts).toEqual([])
  expect((await send(path + '/' + last.id, cashier.token)).status).toBe(404)
})
