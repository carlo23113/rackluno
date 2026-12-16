import { it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@rackluno/database'
import { floorSnapshot, type Branch, type FloorTable } from '@rackluno/shared'
import { io } from 'socket.io-client'
import { login, send, type Login } from './client'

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
  expect(stopped.play).toEqual({ ...again.play, status: 'Awaiting settlement' })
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
