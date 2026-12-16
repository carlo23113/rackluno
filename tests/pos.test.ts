import { beforeAll, afterAll, expect, it } from 'vitest'
import { PrismaClient } from '@rackluno/database'
import {
  floorSnapshot,
  register,
  posResult,
  receipt,
  type Branch,
  type FloorTable,
} from '@rackluno/shared'
import { login, send, type Login } from './client'

const db = new PrismaClient()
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
  const businessId = cashier.rows.find((b) => b.name === 'Makati')!.businessId
  const user = await db.user.findUniqueOrThrow({
    where: { email: 'cashier@rackluno.test' },
  })
  local = await db.branch.create({
    data: { businessId, name: 'POS ' + crypto.randomUUID() },
  })
  await db.assignment.create({ data: { ...scope(local), userId: user.id } })
  await db.menuItem.create({
    data: { ...scope(local), name: 'Iced tea', price: 3500 },
  })
  foreign = other.rows.find((b) => b.name === 'Cebu')!
})
afterAll(async () => {
  await db.$disconnect()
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
  const responses = await Promise.all([post(sale), post(sale)])
  const results = await Promise.all(
    responses.map(async (r) => {
      expect(r.status).toBe(200)
      return posResult.parse(await r.json()).receipt!
    }),
  )
  const saved = results[0]!
  expect(saved).toEqual(results[1])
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
  const refund = { action: 'refund', receiptId: saved.id, shiftId, reason }
  expect((await post(refund)).status).toBe(403)
  expect((await post({ action: 'open', opening: 30000 }, owner)).status).toBe(
    200,
  )
  refund.shiftId = (await get(owner)).shift!.id
  expect((await post({ ...refund, reason: '' }, owner)).status).toBe(400)
  expect((await post(refund, owner)).status).toBe(200)
  expect((await post(refund, owner)).status).toBe(409)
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
