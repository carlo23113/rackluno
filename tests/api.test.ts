import { createHash, randomBytes } from 'node:crypto'
import { session, tenants } from '@rackluno/shared'
import 'dotenv/config'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { PrismaClient } from '@rackluno/database'
import { branch, staff } from '@rackluno/shared'

import { base, login, send, type Login } from './client'
const db = new PrismaClient()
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
it('restricts the directory and creates only branch-scoped employee accounts', async () => {
  const path = owner.path + '/users'
  const input = {
    email: crypto.randomUUID() + '@rackluno.test',
    password: crypto.randomUUID(),
    branchId: owner.rows[0]!.id,
    role: 'STAFF',
    reason,
  }
  for (const actor of [other, manager, cashier]) {
    expect((await send(path, actor.token)).status).toBe(403)
    expect((await send(path, actor.token, input)).status).toBe(403)
  }
  expect(
    (await send(path, owner.token, { ...input, role: 'OWNER' })).status,
  ).toBe(400)
  expect(
    (await send(path, owner.token, { ...input, branchId: other.rows[0]!.id }))
      .status,
  ).toBe(404)
  const result = await send(path, owner.token, input)
  expect(result.status).toBe(201)
  const user = staff.parse(await result.json())
  expect(user).toMatchObject({
    email: input.email,
    branchIds: [input.branchId],
    role: 'STAFF',
  })
  expect((await send(path, owner.token, input)).status).toBe(409)
  expect(
    await db.audit.count({
      where: { targetId: user.userId, branchId: input.branchId, reason },
    }),
  ).toBe(1)
  const users = staff
    .array()
    .parse(await (await send(path, owner.token)).json())
  expect(users).toContainEqual(user)
  expect(users.some((row) => row.email === 'other@rackluno.test')).toBe(false)
  expect(users.some((row) => row.role === 'CUSTOMER')).toBe(true)
  const edit = (fields: object, actor = owner) =>
    send(path + '/access', actor.token, {
      userId: user.userId,
      version: 0,
      role: 'CASHIER',
      permissions: ['OPERATIONS'],
      branchIds: [input.branchId],
      reason,
      ...fields,
    })
  for (const actor of [other, manager, cashier])
    expect((await edit({}, actor)).status).toBe(403)
  expect((await edit({ role: 'OWNER' })).status).toBe(400)
  expect(
    (await edit({ userId: users.find((u) => u.role === 'OWNER')!.userId }))
      .status,
  ).toBe(404)
  expect((await edit({ branchIds: [other.rows[0]!.id] })).status).toBe(404)
  expect((await edit({ permissions: ['REGISTER_ADMIN'] })).status).toBe(400)
  expect(
    (await Promise.all([edit({}), edit({})])).map((r) => r.status).sort(),
  ).toEqual([204, 409])
  expect((await edit({ version: 1, branchIds: [] })).status).toBe(204)
  expect(await db.assignment.count({ where: { userId: user.userId } })).toBe(0)
})
it('keeps platform access independent of memberships and scopes invoice changes', async () => {
  const path = '/platform'
  for (const user of [owner, other, manager, cashier]) {
    expect((await send(path, user.token)).status).toBe(403)
    expect(
      (
        await send(path, user.token, {
          action: 'ISSUE',
          businessId: owner.rows[0]!.businessId,
          subscriptionVersion: 0,
          reason,
        })
      ).status,
    ).toBe(403)
  }
  // Start from a disposable refresh session to stay within the shared login throttle.
  const refresh = randomBytes(48).toString('hex')
  await db.authSession.create({
    data: {
      user: { connect: { email: 'platform@rackluno.test' } },
      digest: createHash('sha256').update(refresh).digest('hex'),
      expiresAt: new Date(Date.now() + 60000),
    },
  })
  const token = session.parse(
    await (await send('/auth/refresh', '', {}, 'refresh=' + refresh)).json(),
  ).accessToken
  expect((await send(owner.path + '/branches', token)).status).toBe(403)
  const save = async (data: object) =>
    (await send(path, token, { ...data, reason })).status
  const list = async () => tenants.parse(await (await send(path, token)).json())
  const name = 'Tenant ' + crypto.randomUUID()
  const email = crypto.randomUUID() + '@rackluno.test'
  const create = {
    action: 'CREATE',
    name,
    email,
    password: crypto.randomUUID(),
  }
  expect(await save(create)).toBe(204)
  expect(await save(create)).toBe(409)
  const row = (await list()).find((t) => t.name === name)!
  expect(row.owners).toEqual([email])
  const businessId = row.id
  const plan = {
    businessId,
    action: 'SUBSCRIBE',
    subscriptionStatus: 'ACTIVE',
    monthlyPrice: 12345,
    plan: 'Test',
    nextBill: '2027-01-01',
  }
  expect(await save({ ...plan, subscriptionVersion: 0 })).toBe(204)
  const issue = { businessId, action: 'ISSUE', subscriptionVersion: 1 }
  expect((await Promise.all([save(issue), save(issue)])).sort()).toEqual([
    204, 409,
  ])
  expect(await save({ ...issue, subscriptionVersion: 2 })).toBe(409)
  const read = async () => (await list()).find((t) => t.id === businessId)!
  const invoiceId = (await read()).invoices[0]!.id
  const foreign = (await list()).find(
    (t) => t.id === other.rows[0]!.businessId,
  )!
  expect(
    await save({
      action: 'PAY',
      invoiceId,
      businessId: foreign.id,
      subscriptionVersion: foreign.subscriptionVersion,
    }),
  ).toBe(404)
  expect(
    await save({ ...plan, monthlyPrice: 88888, subscriptionVersion: 2 }),
  ).toBe(204)
  expect(
    await save({
      businessId,
      invoiceId,
      action: 'PAY',
      subscriptionVersion: 3,
    }),
  ).toBe(204)
  expect(
    await save({
      businessId,
      invoiceId,
      action: 'VOID',
      subscriptionVersion: 4,
    }),
  ).toBe(409)
  const result = await read()
  expect(result.invoices[0]).toMatchObject({ amount: 12345, status: 'PAID' })
  expect(result.nextBill).toBe('2027-02-01')
  expect(result.history).toHaveLength(5)
  expect(result.history[0]).toMatchObject({
    actor: 'platform@rackluno.test',
    reason,
  })
  expect(await save({ ...issue, subscriptionVersion: 4 })).toBe(204)
  const second = (await read()).invoices[0]!
  expect(second).toMatchObject({ amount: 88888, status: 'OPEN' })
  expect(
    await save({
      businessId,
      invoiceId: second.id,
      action: 'VOID',
      subscriptionVersion: 5,
    }),
  ).toBe(204)
  expect((await read()).invoices[0]?.status).toBe('VOID')
  expect(await save({ ...issue, subscriptionVersion: 6 })).toBe(204)
  expect(
    await save({
      ...plan,
      subscriptionStatus: 'PAUSED',
      subscriptionVersion: 7,
      nextBill: '2027-03-01',
    }),
  ).toBe(204)
  expect(await save({ ...issue, subscriptionVersion: 8 })).toBe(409)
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
