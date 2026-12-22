import { it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@rackluno/database'
import {
  displaySettings,
  storeSettings,
  allDayHours,
  type OperatingHours,
  displaySnapshot,
  businessPricing,
  availabilityResult,
  bookingList,
  calendarDay,
  posResult,
  register,
  floorSnapshot,
  tableHistory,
  type Branch,
  type FloorTable,
} from '@rackluno/shared'
import { io } from 'socket.io-client'
import { base, login, send, type Login } from './client'

const db = new PrismaClient()
let owner: Login, cashier: Login, other: Login, staff: Login
let local: Branch, foreign: Branch, unassigned: Branch
const reason = 'Floor test'
const path = (b: Branch) =>
  '/businesses/' + b.businessId + '/branches/' + b.id + '/floor'
const read = async (b = local, user = owner) =>
  floorSnapshot.parse(await (await send(path(b), user.token)).json()).tables
const act = async (body: object, user = owner, b = local) =>
  (await send(path(b), user.token, { reason, ...body })).status
const command = (t: FloorTable, action: string) => ({
  action,
  version: t.version,
  tableId: t.id,
  sessionId: action === 'start' ? undefined : t.play?.id,
})
const transfer = (from: FloorTable, to: FloorTable) => ({
  ...command(from, 'transfer'),
  destinationId: to.id,
  destinationVersion: to.version,
})
const find = async (id: string) => (await read()).find((t) => t.id === id)!
async function add(hourly = 20000) {
  const name = 'Test ' + crypto.randomUUID()
  expect(await act({ action: 'add', name, category: 'Standard', hourly })).toBe(
    204,
  )
  return (await read()).find((t) => t.name === name)!
}
beforeAll(async () => {
  ;[owner, cashier, other, staff] = await Promise.all([
    login('owner'),
    login('cashier'),
    login('other'),
    login('staff'),
  ])
  local = cashier.rows.find((b) => b.name === 'Makati')!
  unassigned = owner.rows.find((b) => b.name === 'Pasig')!
  foreign = other.rows[0]!
})
afterAll(async () => {
  await db.$disconnect()
})
it('allows only one concurrent start and enforces the partial unique index', async () => {
  const t = await add()
  const start = command(t, 'start')
  expect((await Promise.all([act(start), act(start, cashier)])).sort()).toEqual(
    [204, 409],
  )
  await expect(
    db.playSession.create({
      data: {
        tableId: t.id,
        businessId: local.businessId,
        branchId: local.id,
        hourly: t.hourly,
        startedAt: new Date(),
      },
    }),
  ).rejects.toMatchObject({ code: 'P2002' })
  expect((await find(t.id)).version).toBe(1)
})
it('retains pauses and rate on transfer, protects destinations and freezes stopped play', async () => {
  const a = await add(),
    b = await add(30000),
    c = await add()
  expect(
    await act({
      action: 'configure',
      tableId: c.id,
      version: c.version,
      hourly: 10000,
      maintenance: true,
    }),
  ).toBe(204)
  const closed = await find(c.id)
  expect(await act(command(closed, 'start'))).toBe(409)
  expect(await act(command(a, 'start'), cashier)).toBe(204)
  const playing = await find(a.id)
  expect(
    await act({
      action: 'configure',
      tableId: a.id,
      version: playing.version,
      hourly: 25000,
      maintenance: false,
    }),
  ).toBe(204)
  expect(await act(command(await find(a.id), 'pause'), cashier)).toBe(204)
  const paused = await find(a.id)
  expect(paused.play?.status).toBe('Paused')
  expect(await act(transfer(paused, closed))).toBe(409)
  expect(await act(transfer(paused, (await read(foreign, other))[0]!))).toBe(
    404,
  )
  expect(await act(transfer(paused, (await read(unassigned))[0]!))).toBe(404)
  expect(await act(transfer(paused, b), cashier)).toBe(204)
  expect((await find(a.id)).play).toBeNull()
  const moved = await find(b.id)
  expect(moved.play).toEqual(paused.play)
  expect(moved.play?.hourly).toBe(20000)
  expect(await act(command(await find(a.id), 'start'))).toBe(204)
  expect(await act(transfer(moved, await find(a.id)))).toBe(409)
  expect(await act(command(moved, 'resume'))).toBe(204)
  expect(await act(command(await find(b.id), 'pause'))).toBe(204)
  const again = await find(b.id)
  expect(await act(command(again, 'stop'))).toBe(204)
  const stopped = await find(b.id)
  expect(stopped.play).toEqual({
    ...again.play,
    status: 'Awaiting settlement',
    pauses: again.play!.pauses.map((p) => ({
      ...p,
      endedAt: p.endedAt ?? expect.any(String),
    })),
  })
  expect(
    await act({ action: 'start', tableId: b.id, version: stopped.version }),
  ).toBe(409)
  expect(await act(command(stopped, 'resume'))).toBe(409)
  expect((await find(b.id)).play).toEqual(stopped.play)
  expect(
    await db.playPause.count({
      where: { sessionId: moved.play!.id, endedAt: { not: null } },
    }),
  ).toBe(2)
  expect(
    await db.audit.count({
      where: { targetId: moved.play!.id, action: 'FLOOR_TRANSFER', reason },
    }),
  ).toBe(1)
})
it('denies cross-branch resources, forged fees and staff writes', async () => {
  const name = 'Foreign ' + crypto.randomUUID()
  expect(
    await act(
      { action: 'add', name, category: 'Standard', hourly: 20000 },
      other,
      foreign,
    ),
  ).toBe(204)
  const t = (await read(foreign, other)).find((table) => table.name === name)!
  expect((await send(path(foreign), owner.token)).status).toBe(403)
  expect((await send(path(unassigned), cashier.token)).status).toBe(403)
  expect(await act(command(t, 'start'), staff, foreign)).toBe(403)
  expect(await act(command(t, 'start'))).toBe(404)
  expect(
    await act(
      {
        action: 'configure',
        tableId: t.id,
        version: 0,
        hourly: 5,
        maintenance: false,
      },
      cashier,
    ),
  ).toBe(403)
  expect(await act({ ...command(t, 'start'), fee: 0 })).toBe(400)
  await expect(
    db.playSession.create({
      data: {
        tableId: t.id,
        businessId: local.businessId,
        branchId: local.id,
        hourly: 20000,
        startedAt: new Date(),
      },
    }),
  ).rejects.toMatchObject({ code: 'P2003' })
})
function subscribe(b: Branch, user: Login) {
  return new Promise<string>((resolve) => {
    const socket = io(process.env.NUXT_PUBLIC_API ?? 'http://localhost:3001', {
      forceNew: true,
      reconnection: false,
      transports: ['websocket'],
      extraHeaders: {
        Origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
      },
      auth: { businessId: b.businessId, branchId: b.id, token: user.token },
    })
    function done(result: string) {
      socket.disconnect()
      resolve(result)
    }
    socket.on('ready', () => done('ready'))
    socket.on('connect_error', (e) => done(e.message))
  })
}
it('authorizes Socket.IO room handshakes with current session and branch scope', async () => {
  expect(await subscribe(local, cashier)).toBe('ready')
  expect(await subscribe(unassigned, cashier)).toBe('Access denied')
  expect(await subscribe(foreign, owner)).toBe('Access denied')
  expect(await subscribe({ ...local, id: foreign.id }, owner)).toBe(
    'Access denied',
  )
  expect(await subscribe(local, { ...owner, token: 'invalid' })).toBe(
    'Access denied',
  )
})

it('persists exactly 25000 centavos on stop and keeps the table reserved', async () => {
  const table = await add()
  const scope = { businessId: local.businessId, branchId: local.id }
  const at = (minutes: number) => new Date(Date.UTC(2025, 0, 1, 0, minutes))
  const play = await db.playSession.create({
    data: { ...scope, tableId: table.id, hourly: 20000, startedAt: at(0) },
  })
  // An open pause at minute 90 pins the active clock to this deterministic fixture.
  await db.playPause.createMany({
    data: [
      { ...scope, sessionId: play.id, startedAt: at(30), endedAt: at(45) },
      { ...scope, sessionId: play.id, startedAt: at(90) },
    ],
  })
  const paused = await find(table.id)
  expect(paused.play?.activeMs).toBe(4500000)
  expect(await act(command(paused, 'stop'))).toBe(204)
  expect(
    (await db.playSession.findUniqueOrThrow({ where: { id: play.id } }))
      .finalFee,
  ).toBe(25000n)
  expect((await find(table.id)).play?.fee).toBe(25000)
  await expect(
    db.playSession.create({
      data: {
        ...scope,
        tableId: table.id,
        hourly: 20000,
        startedAt: new Date(),
      },
    }),
  ).rejects.toMatchObject({ code: 'P2002' })
})

const bookings = (b: Branch) => path(b).replace('/floor', '/bookings')
const preview = (
  actor: Login,
  {
    tableId,
    startsAt,
    endsAt,
  }: { tableId: string; startsAt: string; endsAt: string },
  branch = local,
) =>
  send(
    bookings(branch) +
      '/availability?' +
      new URLSearchParams({ tableId, startsAt, endsAt }),
    actor.token,
  )
const schedule = async (actor: Login) =>
  bookingList.parse(await (await send(bookings(local), actor.token)).json())
const change = async (actor: Login, cmd: object, b = local) =>
  (await send(bookings(b), actor.token, cmd)).status
it('protects customer accounts, overlapping slots and cancellation across branches', async () => {
  const customer = await login('customer')
  const t = await add()
  const { customers, tables } = await schedule(customer)
  expect(
    tables.every((t) => t.version === undefined && t.occupied === undefined),
  ).toBe(true)
  expect(customers).toHaveLength(1)
  const customerId = customers[0]!.userId
  expect(await subscribe(local, customer)).toBe('Access denied')
  for (const url of [
    path(local),
    bookings(foreign),
    path(local).replace('/floor', '/pos'),
    owner.path + '/staff',
    owner.path + '/reports?from=2025-01-01&to=2025-01-02&interval=daily',
    path(local).replace('/floor', '/inventory'),
  ]) {
    expect((await send(url, customer.token)).status).toBe(403)
  }
  expect((await send(bookings(unassigned), cashier.token)).status).toBe(403)
  expect((await send(bookings(foreign), staff.token)).status).toBe(403)
  const email = crypto.randomUUID() + '@rackluno.test'
  const enroll = {
    action: 'enroll',
    email,
    password: crypto.randomUUID(),
    discountPercent: 15,
    reason,
  }
  expect(await change(customer, enroll)).toBe(403)
  expect(await change(owner, enroll)).toBe(204)
  expect(await change(owner, enroll)).toBe(409)
  const second = (await schedule(owner)).customers.find(
    (c) => c.email === email,
  )!
  expect(
    await change(customer, {
      action: 'discount',
      customerId,
      discountPercent: 90,
      reason,
    }),
  ).toBe(403)
  const at = (h: number) => new Date(Date.now() + h * 3600000).toISOString()
  const slot = {
    action: 'reserve',
    tableId: t.id,
    startsAt: at(2),
    endsAt: at(4),
  }
  expect(await change(customer, { ...slot, customerId: second.userId })).toBe(
    403,
  )
  expect(await change(customer, { ...slot, endsAt: slot.startsAt })).toBe(400)
  expect(await change(other, { ...slot, customerId }, foreign)).toBe(404)
  expect(
    (
      await Promise.all([
        change(customer, slot),
        change(customer, { ...slot, startsAt: at(3) }),
      ])
    ).sort(),
  ).toEqual([204, 409])
  expect(
    await act({ ...command(await find(t.id), 'archive'), archived: true }),
  ).toBe(409)
  const held = (await schedule(customer)).reservations.find(
    (r) => r.tableId === t.id,
  )!
  const row = {
    businessId: local.businessId,
    branchId: local.id,
    customerId,
    tableId: t.id,
    startsAt: new Date(slot.startsAt),
    endsAt: new Date(slot.endsAt),
  }
  await expect(db.reservation.create({ data: row })).rejects.toThrow(
    /reservation_no_overlap|exclusion constraint/,
  )
  await expect(
    db.reservation.create({ data: { ...row, branchId: foreign.id } }),
  ).rejects.toMatchObject({ code: 'P2003' })
  expect(
    await change(owner, {
      ...slot,
      customerId: second.userId,
      startsAt: slot.endsAt,
      endsAt: at(6),
    }),
  ).toBe(204)
  const otherBooking = (await schedule(owner)).reservations.find(
    (r) => r.tableId === t.id && r.customerId === second.userId,
  )!
  expect(
    (await schedule(customer)).reservations.some(
      (r) => r.id === otherBooking.id,
    ),
  ).toBe(false)
  const calendar = (b: Branch, day: string, user: Login) =>
    send(bookings(b) + '/calendar?date=' + day, user.token)
  for (const [b, user] of [
    [foreign, customer],
    [foreign, owner],
    [unassigned, cashier],
    [foreign, staff],
  ] as const) {
    expect((await calendar(b, '2026-01-01', user)).status).toBe(403)
  }
  expect((await calendar(local, '2026-02-30', customer)).status).toBe(400)
  const readTimes = async (date: string) => {
    const response = await calendar(local, date, customer)
    expect(response.status).toBe(200)
    const result = calendarDay.parse(await response.json())
    const table = result.tables.find((item) => item.id === t.id)!
    expect(table.occupied).toBeUndefined()
    return table.reservations
  }
  const dateOf = (iso: string) =>
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila' }).format(
      new Date(iso),
    )
  expect(await readTimes(dateOf(otherBooking.startsAt))).toContainEqual({
    startsAt: otherBooking.startsAt,
    endsAt: otherBooking.endsAt,
  })
  const cancel = { action: 'cancel', reservationId: held.id, reason }
  expect(
    await change(customer, { ...cancel, reservationId: otherBooking.id }),
  ).toBe(404)
  expect(await change(other, cancel, foreign)).toBe(404)
  expect(await act({ ...command(t, 'start'), reservationId: held.id })).toBe(
    409,
  )
  expect(
    await act({ ...command(t, 'configure'), hourly: 20000, maintenance: true }),
  ).toBe(409)
  expect(await change(customer, cancel)).toBe(204)
  expect(
    (await readTimes(dateOf(held.startsAt))).some(
      (r) => r.startsAt === held.startsAt,
    ),
  ).toBe(false)
  const night = {
    action: 'reserve',
    tableId: t.id,
    startsAt: '2090-03-01T15:45:00.000Z',
    endsAt: '2090-03-01T16:30:00.000Z',
  }
  expect((await preview(customer, night, foreign)).status).toBe(403)
  expect(
    (
      await preview(customer, {
        ...night,
        tableId: (await read(foreign, other))[0]!.id,
      })
    ).status,
  ).toBe(404)
  expect(
    (await preview(customer, { ...night, endsAt: night.startsAt })).status,
  ).toBe(400)
  expect(await (await preview(customer, night)).json()).toEqual({
    conflict: null,
    alternatives: [],
  })
  expect(await change(customer, night)).toBe(204)
  const result = availabilityResult.parse(
    await (
      await preview(customer, {
        ...night,
        startsAt: '2090-03-01T15:00:00.000Z',
        endsAt: '2090-03-02T01:00:00.000Z',
      })
    ).json(),
  )
  expect(result.conflict).toEqual({
    kind: 'reservation',
    startsAt: night.startsAt,
    endsAt: night.endsAt,
  })
  expect(result.alternatives.length).toBeGreaterThan(0)
  for (const alternative of result.alternatives) {
    expect(
      (
        await (
          await preview(customer, { ...night, tableId: alternative.id })
        ).json()
      ).conflict,
    ).toBeNull()
  }
  expect(
    (
      await (
        await preview(customer, {
          ...night,
          startsAt: night.endsAt,
          endsAt: '2090-03-01T18:00:00.000Z',
        })
      ).json()
    ).conflict,
  ).toBeNull()
  for (const d of ['2090-03-01', '2090-03-02'])
    expect(await readTimes(d)).toEqual([
      { startsAt: night.startsAt, endsAt: night.endsAt },
    ])
  expect(await readTimes('2090-03-03')).toEqual([])
  expect(await change(customer, slot)).toBe(204)
})
it('checks in once and retains the original discount through transfer, settlement and retry', async () => {
  const t = await add(),
    dest = await add(30000)
  const email = crypto.randomUUID() + '@rackluno.test'
  expect(
    await change(owner, {
      action: 'enroll',
      email,
      password: crypto.randomUUID(),
      discountPercent: 10,
      reason,
    }),
  ).toBe(204)
  const customerId = (await schedule(owner)).customers.find(
    (c) => c.email === email,
  )!.userId
  const scope = { businessId: local.businessId, branchId: local.id }
  const startsAt = new Date(Date.now() - 7200000)
  const booking = await db.reservation.create({
    data: {
      ...scope,
      customerId,
      tableId: t.id,
      startsAt,
      endsAt: new Date(Date.now() + 3600000),
    },
  })
  const checkIn = { ...command(t, 'start'), reservationId: booking.id }
  expect(await act(command(t, 'start'))).toBe(409)
  expect(await act({ ...checkIn, discountPercent: 80 })).toBe(400)
  expect(await act(checkIn, cashier)).toBe(204)
  expect(await act(checkIn, cashier)).toBe(409)
  expect(
    await change(cashier, {
      action: 'cancel',
      reservationId: booking.id,
      reason,
    }),
  ).toBe(409)
  const started = await find(t.id)
  expect(started.play?.discountPercent).toBe(10)
  expect(
    await change(owner, {
      action: 'discount',
      customerId,
      discountPercent: 0,
      reason,
    }),
  ).toBe(204)
  const blocked = await add()
  const slot = {
    action: 'reserve',
    customerId,
    tableId: blocked.id,
    startsAt: new Date(booking.endsAt.getTime() - 60000).toISOString(),
    endsAt: booking.endsAt.toISOString(),
  }
  expect(await change(owner, slot)).toBe(204)
  expect(await act(transfer(started, blocked))).toBe(409)
  expect(await act(transfer(started, dest))).toBe(204)
  const movedSlot = { ...slot, tableId: dest.id }
  expect(await change(owner, movedSlot)).toBe(409)
  const check = availabilityResult.parse(
    await (await preview(owner, movedSlot)).json(),
  )
  expect(check.conflict).toMatchObject({
    kind: 'reservation',
    endsAt: slot.endsAt,
  })
  const date = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Manila',
  }).format(new Date(slot.startsAt))
  const day = calendarDay.parse(
    await (
      await send(bookings(local) + '/calendar?date=' + date, owner.token)
    ).json(),
  )
  expect(day.tables.find((t) => t.id === dest.id)?.reservations).toContainEqual(
    {
      startsAt:
        check.conflict?.kind === 'reservation' ? check.conflict.startsAt : '',
      endsAt: slot.endsAt,
      checkedIn: true,
    },
  )
  expect(
    await change(owner, {
      ...movedSlot,
      startsAt: slot.endsAt,
      endsAt: new Date(booking.endsAt.getTime() + 3600000).toISOString(),
    }),
  ).toBe(204)
  const sessionId = started.play!.id
  await db.playSession.update({
    where: { id: sessionId },
    data: { startedAt: startsAt },
  })
  await db.playPause.create({
    data: {
      ...scope,
      sessionId,
      startedAt: new Date(startsAt.getTime() + 4500000),
    },
  })
  expect(await act(command(await find(dest.id), 'stop'))).toBe(204)
  const stopped = await find(dest.id)
  expect(stopped.play?.fee).toBe(22500)
  const url = path(local).replace('/floor', '/pos')
  const post = (cmd: object) => send(url, owner.token, cmd)
  expect((await post({ action: 'open', opening: 0 })).status).toBe(200)
  const shiftId = register.parse(await (await send(url, owner.token)).json())
    .shift!.id
  const sale = {
    action: 'checkout',
    shiftId,
    checkoutKey: crypto.randomUUID(),
    sessionId,
    tableId: dest.id,
    version: stopped.version,
    payments: [{ method: 'CASH', amount: 22500 }],
  }
  const first = posResult.parse(await (await post(sale)).json())
  expect(first.receipt).toMatchObject({
    fee: 22500,
    total: 22500,
    discount: 2500,
    discountPercent: 10,
  })
  expect(posResult.parse(await (await post(sale)).json())).toEqual(first)
  expect(await db.receipt.count({ where: { sessionId } })).toBe(1)
  expect(
    (await post({ action: 'close', shiftId, counted: 22500 })).status,
  ).toBe(200)
  expect(
    await act({
      ...command(await find(t.id), 'start'),
      reservationId: booking.id,
    }),
  ).toBe(409)
})

it('serializes starts and bookings, protects extensions and moves the remaining window', async () => {
  const a = await add(),
    b = await add(),
    c = await add()
  const customerId = (await schedule(owner)).customers[0]!.userId
  const later = (minutes: number) =>
    new Date(Date.now() + minutes * 60000).toISOString()
  const reserve = (tableId: string, from: number, to: number) =>
    change(owner, {
      action: 'reserve',
      customerId,
      tableId,
      startsAt: later(from),
      endsAt: later(to),
    })
  expect(await reserve(a.id, 75, 120)).toBe(204)
  expect(await act(command(a, 'start'))).toBe(409)
  expect(await act({ ...command(a, 'start'), minutes: 90 })).toBe(409)
  expect(await act({ ...command(a, 'start'), minutes: 0 })).toBe(400)
  expect(await act({ ...command(a, 'start'), minutes: 30 }, cashier)).toBe(204)
  const active = await find(a.id)
  const extend = { ...command(active, 'extend'), minutes: 30 }
  expect(await act({ ...extend, minutes: 60 })).toBe(409)
  expect(await act(extend, cashier)).toBe(204)
  expect(await act(extend, cashier)).toBe(409)
  const changed = await find(a.id)
  expect(
    Date.parse(changed.play!.plannedEnd!) - Date.parse(changed.play!.startedAt),
  ).toBe(3600000)
  expect(await reserve(a.id, 40, 55)).toBe(409)
  expect(await reserve(b.id, 25, 35)).toBe(204)
  expect(await act(transfer(changed, b))).toBe(409)
  expect(await act(transfer(changed, c))).toBe(204)
  expect((await find(c.id)).play?.plannedEnd).toBe(changed.play?.plannedEnd)
  expect(await reserve(a.id, 40, 55)).toBe(204)
  expect(await reserve(c.id, 40, 55)).toBe(409)
  const date = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Manila',
  }).format(new Date())
  const calendar = calendarDay.parse(
    await (
      await send(bookings(local) + '/calendar?date=' + date, owner.token)
    ).json(),
  )
  expect(calendar.tables.find((t) => t.id === c.id)?.walkIn?.endsAt).toBe(
    changed.play!.plannedEnd,
  )
  expect(calendar.tables.find((t) => t.id === a.id)?.walkIn).toBeUndefined()
  const race = await add()
  const results = await Promise.all([
    act({ ...command(race, 'start'), minutes: 60 }),
    reserve(race.id, 20, 45),
  ])
  expect(results.sort()).toEqual([204, 409])
  const open = await add()
  expect(await act(command(open, 'start'))).toBe(204)
  expect(await reserve(open.id, 60, 90)).toBe(409)
  expect(
    (
      await (
        await preview(owner, {
          tableId: open.id,
          startsAt: later(60),
          endsAt: later(90),
        })
      ).json()
    ).conflict,
  ).toEqual({ kind: 'walkIn', endsAt: null })
  expect(
    await act({ ...command(await find(open.id), 'extend'), minutes: 30 }),
  ).toBe(204)
  expect(await reserve(open.id, 60, 90)).toBe(204)
})
it('settles an expired paused walk-in at its deadline once, even after downtime', async () => {
  const t = await add()
  const scope = { businessId: local.businessId, branchId: local.id }
  const at = (minutes: number) =>
    new Date(Date.UTC(2025, 0, 1, 7, 12 + minutes))
  const play = await db.playSession.create({
    data: {
      ...scope,
      tableId: t.id,
      startedAt: at(0),
      plannedEnd: at(60),
      hourly: 20000,
    },
  })
  await db.playPause.create({
    data: { ...scope, sessionId: play.id, startedAt: at(45) },
  })
  const expired = await find(t.id)
  expect(expired.play).toMatchObject({
    status: 'Awaiting settlement',
    activeMs: 2700000,
    fee: 15000,
  })
  expect(await act({ ...command(expired, 'extend'), minutes: 30 })).toBe(409)
  expect(await act(command(expired, 'resume'))).toBe(409)
  const url = path(local).replace('/floor', '/pos')
  const post = (cmd: object) => send(url, owner.token, cmd)
  expect((await post({ action: 'open', opening: 0 })).status).toBe(200)
  const shiftId = register.parse(await (await send(url, owner.token)).json())
    .shift!.id
  const sale = {
    action: 'checkout',
    sessionId: play.id,
    tableId: t.id,
    version: expired.version,
    shiftId,
    checkoutKey: crypto.randomUUID(),
    payments: [{ method: 'CASH', amount: 15000 }],
  }
  const receipt = posResult.parse(await (await post(sale)).json())
  expect(receipt.receipt).toMatchObject({ fee: 15000, activeMs: 2700000 })
  expect(posResult.parse(await (await post(sale)).json())).toEqual(receipt)
  expect(
    await db.playSession.findUnique({
      where: { id: play.id },
      include: { pauses: true },
    }),
  ).toMatchObject({
    stoppedAt: at(60),
    finalFee: 15000n,
    pauses: [{ endedAt: at(60) }],
  })
  expect(
    (await post({ action: 'close', shiftId, counted: 15000 })).status,
  ).toBe(200)
})

it('scopes presets, placements, transfers and archived history to the branch', async () => {
  const category = crypto.randomUUID(),
    name = 'Plan ' + category,
    room = 'Level 2'
  const snapshot = async () =>
    floorSnapshot.parse(await (await send(path(local), owner.token)).json())
  expect(await act({ action: 'category', name: category, hourly: 35000 })).toBe(
    204,
  )
  expect(await act({ action: 'add', name, category, room })).toBe(204)
  const a = (await read()).find((t) => t.name === name)!
  expect(a.hourly).toBe(35000)
  const preset = (await snapshot()).categories.find((c) => c.name === category)!
  const existing = { id: preset.id, version: preset.version }
  expect(await act({ action: 'removeCategory', ...existing })).toBe(409)
  expect(
    await act({
      action: 'category',
      existing,
      name: 'VIP' + category,
      hourly: 40000,
    }),
  ).toBe(204)
  expect(await find(a.id)).toMatchObject({
    hourly: 35000,
    category: 'VIP' + category,
  })
  const b = await add()
  expect(
    await act({
      ...command(b, 'edit'),
      name: 'New ' + category,
      category: 'VIP' + category,
      room,
      hourly: 40000,
    }),
  ).toBe(204)
  const place = (t: FloorTable) => ({
    ...command(t, 'position'),
    posX: 20,
    posY: 50,
    rotation: 90,
  })
  expect(await act(place(a))).toBe(409)
  const position = place(await find(a.id))
  expect(await act(position, cashier)).toBe(403)
  expect(await act(position)).toBe(204)
  expect(await act(place(await find(b.id)))).toBe(409)
  expect(await act(command(await find(a.id), 'start'))).toBe(204)
  const playing = await find(a.id)
  expect(
    await act({
      action: 'archive',
      tableId: a.id,
      version: playing.version,
      archived: true,
    }),
  ).toBe(409)
  expect(await act(transfer(playing, await find(b.id)))).toBe(204)
  expect(
    await act({ ...command(await find(a.id), 'archive'), archived: true }),
  ).toBe(204)
  expect(await find(a.id)).toBeUndefined()
  expect((await schedule(owner)).tables.some((t) => t.id === a.id)).toBe(false)
  const history = (id: string, user = owner) =>
    send(path(local) + '/' + id + '/history', user.token)
  expect((await history((await read(foreign, other))[0]!.id)).status).toBe(404)
  expect((await history(a.id, cashier)).status).toBe(403)
  const result = tableHistory.parse(await (await history(a.id)).json())
  expect(result.sessions[0]).toMatchObject({
    id: playing.play!.id,
    visits: [{ transferred: true }],
  })
  const archived = (await snapshot()).archived.find((t) => t.id === a.id)!
  expect(
    await act({
      action: 'archive',
      tableId: a.id,
      version: archived.version,
      archived: false,
    }),
  ).toBe(204)
  expect((await find(a.id)).posX).toBeNull()
})

it('snapshots billing policies, denies foreign edits, and settles discounted package overtime once', async () => {
  const t = await add()
  const policy = {
    rounding: 'MINUTE',
    minimum: 1000,
    graceMinutes: 5,
    overtime: true,
    overtimeHourly: 12000,
    packages: [{ name: 'One hour', minutes: 60, price: 9000 }],
  }
  const pricingPath = '/businesses/' + local.businessId + '/pricing'
  const readPricing = async () =>
    businessPricing.parse(await (await send(pricingPath, owner.token)).json())
  const updatePricing = (body: object, user = owner, url = pricingPath) =>
    send(url, user.token, { reason, ...body })
  const set = { version: (await readPricing()).version, pricing: policy }
  expect((await updatePricing(set, cashier)).status).toBe(403)
  expect((await send(pricingPath, cashier.token)).status).toBe(403)
  expect(
    (
      await updatePricing(
        set,
        owner,
        '/businesses/' + foreign.businessId + '/pricing',
      )
    ).status,
  ).toBe(403)
  expect((await updatePricing(set, other)).status).toBe(403)
  expect(
    (await Promise.all([updatePricing(set), updatePricing(set)]))
      .map((r) => r.status)
      .sort(),
  ).toEqual([204, 409])
  expect((await read(unassigned))[0]?.pricing.packages[0]?.name).toBe(
    'One hour',
  )
  expect((await read(foreign, other))[0]?.pricing.packages).toEqual([])
  expect((await add()).pricing.packages[0]?.price).toBe(9000)
  expect(
    await act({
      action: 'pricing',
      tableId: t.id,
      version: t.version,
      pricing: policy,
    }),
  ).toBe(400)
  expect(await act({ ...command(t, 'start'), packageName: 'One hour' })).toBe(
    409,
  )
  const customerId = (await schedule(owner)).customers[0]!.userId
  expect(
    await change(owner, {
      action: 'discount',
      customerId,
      discountPercent: 10,
      reason,
    }),
  ).toBe(204)
  expect(
    await act({
      ...command(await find(t.id), 'start'),
      packageName: 'Missing',
    }),
  ).toBe(409)
  expect(
    await act({
      ...command(await find(t.id), 'start'),
      packageName: 'One hour',
      customerId,
    }),
  ).toBe(204)
  const active = await find(t.id)
  const startedAt = new Date(Date.now() - 70 * 60000)
  const includedEnd = new Date(startedAt.getTime() + 60 * 60000)
  const sessionId = active.play!.id
  await db.playSession.update({
    where: { id: sessionId },
    data: {
      startedAt,
      plannedEnd: includedEnd,
      pricing: {
        ...active.play!.pricing,
        includedEnd: includedEnd.toISOString(),
      },
    },
  })
  await db.playPause.create({
    data: {
      businessId: local.businessId,
      branchId: local.id,
      sessionId,
      startedAt: new Date(startedAt.getTime() + 70 * 60000),
    },
  })
  expect((await find(t.id)).play?.status).toBe('Paused')
  const date = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Manila',
  }).format(new Date())
  const calendar = calendarDay.parse(
    await (
      await send(bookings(local) + '/calendar?date=' + date, owner.token)
    ).json(),
  )
  expect(
    calendar.tables.find((row) => row.id === t.id)?.walkIn?.endsAt,
  ).toBeNull()
  expect(
    await change(owner, {
      action: 'reserve',
      tableId: t.id,
      customerId,
      startsAt: new Date(Date.now() + 3600000).toISOString(),
      endsAt: new Date(Date.now() + 7200000).toISOString(),
    }),
  ).toBe(409)
  expect(
    (
      await updatePricing({
        version: (await readPricing()).version,
        pricing: {},
      })
    ).status,
  ).toBe(204)
  expect((await find(t.id)).play?.pricing.package?.price).toBe(9000)
  const destination = await add()
  expect(await act(transfer(await find(t.id), destination))).toBe(204)
  expect(await act(command(await find(destination.id), 'stop'))).toBe(204)
  const stopped = await find(destination.id)
  expect(stopped.play?.fee).toBe(9000)
  const url = path(local).replace('/floor', '/pos')
  const post = (body: object) => send(url, owner.token, body)
  expect((await post({ action: 'open', opening: 0 })).status).toBe(200)
  const shiftId = register.parse(await (await send(url, owner.token)).json())
    .shift!.id
  const checkout = {
    action: 'checkout',
    shiftId,
    checkoutKey: crypto.randomUUID(),
    sessionId,
    tableId: destination.id,
    version: stopped.version,
    payments: [
      { method: 'CASH', amount: 5000 },
      { method: 'GCASH', amount: 4000 },
    ],
  }
  const receipt = posResult.parse(await (await post(checkout)).json())
  expect(receipt.receipt).toMatchObject({
    fee: 9000,
    discount: 1000,
    overtimeMs: 300000,
    pricing: { package: { name: 'One hour', price: 9000 } },
  })
  expect(posResult.parse(await (await post(checkout)).json())).toEqual(receipt)
  expect((await post({ action: 'close', shiftId, counted: 5000 })).status).toBe(
    200,
  )
})

it('lets owners configure a business before its first branch and audits the business scope', async () => {
  const membership = await db.membership.findFirstOrThrow({
    where: { businessId: local.businessId, role: 'OWNER' },
  })
  const business = await db.business.create({
    data: {
      name: 'New business ' + crypto.randomUUID(),
      planId: '10000000-0000-4000-8000-000000000103',
      plan: 'Enterprise',
      monthlyPrice: 399900,
      subscriptionStatus: 'ACTIVE',
      nextBill: '2099-01-01',
      members: { create: { userId: membership.userId, role: 'OWNER' } },
    },
  })
  const url = '/businesses/' + business.id + '/pricing'
  expect(
    businessPricing.parse(await (await send(url, owner.token)).json()).version,
  ).toBe(0)
  expect(
    (
      await send(url, owner.token, {
        version: 0,
        pricing: { minimum: 500 },
        reason,
      })
    ).status,
  ).toBe(204)
  expect(
    await db.audit.findFirst({
      where: { businessId: business.id, action: 'BILLING_RULES_CHANGED' },
    }),
  ).toMatchObject({ actorId: membership.userId, branchId: null, reason })
  const branch = await db.branch.create({
    data: { name: 'First branch', businessId: business.id },
  })
  expect(
    await act(
      {
        action: 'add',
        name: 'First table',
        category: 'Standard',
        hourly: 20000,
      },
      owner,
      branch,
    ),
  ).toBe(204)
  expect((await read(branch))[0]?.pricing.minimum).toBe(500)
})

it('enforces custom employee permissions and revocation on an existing login', async () => {
  const url = other.path + '/users'
  const employee = (await (await send(url, other.token)).json()).find(
    (row: { role: string }) => row.role === 'STAFF',
  )
  const update = (
    version: number,
    permissions: string[],
    branchIds = [foreign.id],
  ) =>
    send(url + '/access', other.token, {
      userId: employee.userId,
      version,
      role: 'STAFF',
      permissions,
      branchIds,
      reason,
    })
  const table = (await read(foreign, other))[0]!
  const configure = {
    action: 'configure',
    tableId: table.id,
    version: table.version,
    hourly: table.hourly,
    maintenance: false,
  }
  expect(await act(configure, staff, foreign)).toBe(403)
  const version = employee.accessVersion
  expect((await update(version, ['OPERATIONS', 'TABLES'])).status).toBe(204)
  expect(await act(configure, staff, foreign)).toBe(204)
  const pos = path(foreign).replace('/floor', '/pos')
  expect(
    (await send(pos, staff.token, { action: 'open', opening: 0 })).status,
  ).toBe(200)
  expect((await update(version + 1, [], [])).status).toBe(409)
  const shiftId = register.parse(await (await send(pos, staff.token)).json())
    .shift!.id
  expect(
    (await send(pos, staff.token, { action: 'close', shiftId, counted: 0 }))
      .status,
  ).toBe(200)
  expect((await update(version + 1, [], [])).status).toBe(204)
  expect((await send(path(foreign), staff.token)).status).toBe(403)
  expect((await update(version + 2, [])).status).toBe(204)
})

it('exposes a limited branch snapshot only while the owner link is valid', async () => {
  const settings = owner.path + '/branches/' + local.id + '/display'
  const change = (body: object) => send(settings, owner.token, body)
  const enable = { action: 'enable', key: null }
  const screen = (key: string) =>
    fetch(base + '/display', { headers: { 'X-Display-Key': key } })
  expect((await screen(local.id)).status).toBe(404)
  expect(await (await send(settings, owner.token)).json()).toEqual({
    key: null,
  })
  for (const user of [cashier, other]) {
    expect((await send(settings, user.token)).status).toBe(403)
    expect((await send(settings, user.token, enable)).status).toBe(403)
  }
  expect(
    (
      await send(
        owner.path + '/branches/' + foreign.id + '/display',
        owner.token,
        enable,
      )
    ).status,
  ).toBe(404)
  const t = await add()
  expect(await act({ ...command(t, 'start'), minutes: 30 })).toBe(204)
  const key = displaySettings.parse(await (await change(enable)).json()).key!
  const readBoard = async () =>
    displaySnapshot.parse(await (await screen(key)).json())
  const board = await readBoard()
  expect(board.branch).toBe(local.name)
  const playing = board.tables.find((row) => row.name === t.name)!
  expect(playing.status).toBe('Playing')
  expect(playing.endsAt).toBeGreaterThan(board.serverTime)
  expect(await act(command(await find(t.id), 'pause'))).toBe(204)
  expect(
    (await readBoard()).tables.find((row) => row.name === t.name)?.status,
  ).toBe('Paused')
  const replacement = displaySettings.parse(
    await (await change({ action: 'replace', key })).json(),
  ).key!
  expect((await screen(key)).status).toBe(404)
  expect((await change({ action: 'disable', key })).status).toBe(409)
  expect((await screen(replacement)).status).toBe(200)
  expect((await change({ action: 'disable', key: replacement })).status).toBe(
    200,
  )
  expect((await screen(replacement)).status).toBe(404)
  expect(
    await db.audit.count({
      where: { branchId: local.id, action: { startsWith: 'DISPLAY_' } },
    }),
  ).toBe(3)
})

it('enforces operating hours for reservations and walk-ins without blocking closeout', async () => {
  const businessId = local.businessId
  const branch = await db.branch.create({
    data: { businessId, name: 'Weekly ' + crypto.randomUUID() },
  })
  const table = await db.floorTable.create({
    data: {
      businessId,
      branchId: branch.id,
      name: 'Club',
      category: 'Standard',
      hourly: 10000,
    },
  })
  const customerId = (
    await db.membership.findFirstOrThrow({
      where: { businessId, role: 'CUSTOMER', active: true },
    })
  ).userId
  const settings = owner.path + '/settings'
  async function update(operatingHours: OperatingHours | null) {
    const current = storeSettings.parse(
      await (await send(settings, owner.token)).json(),
    )
    const { id, ...profile } = current.branches.find((b) => b.id === branch.id)!
    const payload = {
      scope: 'branch',
      branchId: id,
      profile: { ...profile, operatingHours },
      reason,
    }
    expect((await send(settings, other.token, payload)).status).toBe(403)
    expect((await send(settings, owner.token, payload)).status).toBe(204)
  }
  const hours = allDayHours().map(() => ({
    mode: 'custom' as const,
    opens: '18:00',
    closes: '02:00',
  }))
  await update(hours)
  const booking = {
    action: 'reserve',
    customerId,
    tableId: table.id,
    startsAt: '2090-01-05T15:30:00.000Z',
    endsAt: '2090-01-05T18:00:00.000Z',
  }
  expect(
    await change(
      owner,
      { ...booking, endsAt: '2090-01-05T18:01:00.000Z' },
      branch,
    ),
  ).toBe(422)
  expect(
    (
      await preview(
        owner,
        { ...booking, endsAt: '2090-01-05T18:01:00.000Z' },
        branch,
      )
    ).status,
  ).toBe(422)
  expect(await change(owner, booking, branch)).toBe(204)
  const closed = allDayHours().map(() => ({ mode: 'closed' as const }))
  await update(closed)
  const view = calendarDay.parse(
    await (
      await send(bookings(branch) + '/calendar?date=2090-01-05', owner.token)
    ).json(),
  )
  expect(view.operatingHours).toEqual(closed)
  expect(view.tables[0]!.reservations).toHaveLength(1)
  const start = command((await read(branch))[0]!, 'start')
  expect(await act(start, owner, branch)).toBe(422)
  expect(await act({ ...start, minutes: 30 }, owner, branch)).toBe(422)
  const held = await db.reservation.findFirstOrThrow({
    where: { tableId: table.id },
  })
  expect(
    await change(
      owner,
      { action: 'cancel', reservationId: held.id, reason },
      branch,
    ),
  ).toBe(204)
  await update(null)
  expect(await act({ ...start, minutes: 30 }, owner, branch)).toBe(204)
  await update(closed)
  const playing = (await read(branch))[0]!
  expect(
    await act({ ...command(playing, 'extend'), minutes: 30 }, owner, branch),
  ).toBe(422)
  expect(await act(command(playing, 'stop'), owner, branch)).toBe(204)
})
