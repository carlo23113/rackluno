import 'dotenv/config'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { PrismaClient } from '@rackluno/database'
import { branch, session, staff, profile } from '@rackluno/shared'

const db = new PrismaClient()
const base = 'http://localhost:3001'
function send(path: string, token = '', body?: object, cookie = '') {
  return fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-RackLuno': '1',
      Origin: 'http://localhost:3000',
      Authorization: 'Bearer ' + token,
      Cookie: cookie,
    },
    body: JSON.stringify(body),
  })
}
async function login(name: string) {
  const response = await send('/auth/login', '', {
    email: name + '@rackluno.test',
    password: process.env.DEMO_PASSWORD,
  })
  expect(response.status).toBe(200)
  const token = session.parse(await response.json()).accessToken
  const business = profile.parse(await (await send('/me', token)).json())
    .memberships[0]!
  const path = '/businesses/' + business.businessId
  const rows = branch
    .array()
    .parse(await (await send(path + '/branches', token)).json())
  return {
    path,
    token,
    rows,
    cookie: response.headers.get('set-cookie')!.split(';')[0]!,
  }
}
type Login = Awaited<ReturnType<typeof login>>
let owner: Login, other: Login, cashier: Login, manager: Login
const reason = 'Integration test'
beforeAll(async () => {
  ;[owner, other, cashier, manager] = await Promise.all([
    login('owner'),
    login('other'),
    login('cashier'),
    login('manager'),
  ])
})
afterAll(async () => {
  await db.$disconnect()
})
it('checks health, authentication and request origin', async () => {
  expect((await fetch(base + '/health')).status).toBe(200)
  expect((await fetch(base + '/me')).status).toBe(401)
  expect(
    (
      await fetch(base + '/auth/refresh', {
        method: 'POST',
        headers: { Cookie: owner.cookie },
      })
    ).status,
  ).toBe(403)
  expect(
    (
      await send('/auth/login', '', {
        email: 'owner@rackluno.test',
        password: 'wrong',
      })
    ).status,
  ).toBe(401)
})
it('denies substituted business, branch and employee IDs and enforces both database foreign keys', async () => {
  const foreign = other.rows[0]!
  const local = owner.rows[0]!
  const employees = async (u: Login) =>
    staff.array().parse(await (await send(u.path + '/staff', u.token)).json())
  const userId = (await employees(owner))[0]!.userId
  const external = (await employees(other))[0]!.userId
  expect(owner.rows.some((b) => b.id === foreign.id)).toBe(false)
  expect((await send(other.path + '/branches', owner.token)).status).toBe(403)
  expect(
    (
      await send(other.path + '/branches', owner.token, {
        name: 'Blocked',
        reason,
      })
    ).status,
  ).toBe(403)
  const path = owner.path + '/branches/'
  expect((await send(path + foreign.id, owner.token)).status).toBe(404)
  expect(
    (
      await send(path + foreign.id + '/assignments', owner.token, {
        userId,
        reason,
      })
    ).status,
  ).toBe(404)
  expect(
    (
      await send(path + local.id + '/assignments', owner.token, {
        userId: external,
        reason,
      })
    ).status,
  ).toBe(404)
  for (const data of [
    { userId, branchId: foreign.id },
    { userId: external, branchId: local.id },
  ]) {
    await expect(
      db.assignment.create({ data: { businessId: local.businessId, ...data } }),
    ).rejects.toMatchObject({ code: 'P2003' })
  }
})
it('enforces staff scope and logs owner changes atomically', async () => {
  const path = owner.path + '/branches'
  const payload = { name: 'Test ' + crypto.randomUUID(), reason }
  const created = branch.parse(
    await (await send(path, owner.token, payload)).json(),
  )
  expect((await send(path, owner.token, payload)).status).toBe(409)
  const detail = path + '/' + created.id
  const assign = detail + '/assignments'
  const employees = staff
    .array()
    .parse(await (await send(owner.path + '/staff', owner.token)).json())
  const userId = employees.find((p) => p.role === 'CASHIER')!.userId
  for (const actor of [cashier, manager]) {
    expect((await send(detail, actor.token)).status).toBe(404)
    expect((await send(path, actor.token, payload)).status).toBe(403)
    expect((await send(assign, actor.token, { userId, reason })).status).toBe(
      403,
    )
    expect((await send(owner.path + '/staff', actor.token)).status).toBe(403)
    expect(
      branch
        .array()
        .parse(await (await send(path, actor.token)).json())
        .some((b) => b.id === created.id),
    ).toBe(false)
  }
  for (const actor of [owner, cashier])
    expect(
      (await send(assign, actor.token, { userId, reason, role: 'OWNER' }))
        .status,
    ).toBe(400)
  expect((await send(assign, owner.token, { userId, reason })).status).toBe(204)
  expect((await send(detail, cashier.token)).status).toBe(200)
  expect(
    await db.audit.count({ where: { branchId: created.id, reason } }),
  ).toBe(2)
  expect(
    (
      await db.membership.findFirstOrThrow({
        where: { userId, businessId: created.businessId },
      })
    ).role,
  ).toBe('CASHIER')
})
it('allows a single rotation and revokes session on logout', async () => {
  const rotate = (cookie: string) => send('/auth/refresh', '', {}, cookie)
  const pair = await Promise.all([rotate(owner.cookie), rotate(owner.cookie)])
  expect(pair.map((r) => r.status).sort()).toEqual([200, 401])
  const next = pair.find((r) => r.ok)!
  const cookie = next.headers.get('set-cookie')!.split(';')[0]!
  expect((await send('/auth/logout', '', {}, cookie)).status).toBe(204)
  expect((await rotate(cookie)).status).toBe(401)
  expect((await send('/me', owner.token)).status).toBe(401)
})
