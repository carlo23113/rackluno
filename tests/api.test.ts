import { createHash, randomBytes } from 'node:crypto'
import {
  monitoringSnapshot,
  storeSettings,
  auditPage,
  directoryUser,
  ownerBilling,
  closeout,
  session,
  tenants,
  catalogPlan,
  floorSnapshot,
} from '@rackluno/shared'
import 'dotenv/config'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { PrismaClient } from '@rackluno/database'
import { branch, staff } from '@rackluno/shared'

import { base, login, send, type Login } from './client'
const db = new PrismaClient()
async function sessionFor(email: string) {
  const cookie = randomBytes(48).toString('hex')
  await db.authSession.create({
    data: {
      user: { connect: { email } },
      digest: createHash('sha256').update(cookie).digest('hex'),
      expiresAt: new Date(Date.now() + 60000),
    },
  })
  const refreshed = await send('/auth/refresh', '', {}, 'refresh=' + cookie)
  return {
    token: session.parse(await refreshed.json()).accessToken,
    cookie: refreshed.headers.get('set-cookie')!.split(';')[0]!,
  }
}
async function tokenFor(email: string) {
  return (await sessionFor(email)).token
}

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
it('protects service metrics and accepts only categorized browser incidents', async () => {
  const ready = await fetch(base + '/ready')
  expect(ready.status).toBe(200)
  expect(ready.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/)
  const metrics = await send('/metrics', owner.token)
  expect(metrics.status).toBe(
    (process.env.MONITORING_TOKEN?.length ?? 0) >= 32 ? 401 : 404,
  )
  if (
    process.env.MONITORING_TOKEN &&
    process.env.MONITORING_TOKEN.length >= 32
  ) {
    const result = await send('/metrics', process.env.MONITORING_TOKEN)
    expect(result.status).toBe(200)
    expect(await result.text()).toContain('rackluno_database_ready 1')
  }
  const path = '/platform/monitoring'
  expect((await send(path)).status).toBe(401)
  for (const user of [owner, other, cashier])
    expect((await send(path, user.token)).status).toBe(403)
  const incident = { portal: 'Tenant', kind: 'Vue error' }
  const report = '/monitoring/browser'
  expect((await send(report, '', incident)).status).toBe(401)
  expect(
    (await send(report, owner.token, { ...incident, message: 'secret-marker' }))
      .status,
  ).toBe(400)
  expect(
    (await send(report, other.token, { ...incident, portal: 'Platform' }))
      .status,
  ).toBe(403)
  const accepted = await send(report, owner.token, incident)
  expect(accepted.status).toBe(204)
  const admin = await tokenFor('platform@rackluno.test')
  const data = monitoringSnapshot.parse(await (await send(path, admin)).json())
  expect(data.database).toBe(true)
  expect(data.incidents).toContainEqual(
    expect.objectContaining({
      source: 'Browser',
      operation: 'Tenant',
      reference: accepted.headers.get('x-request-id'),
    }),
  )
  expect(JSON.stringify(data)).not.toContain('secret-marker')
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
it('isolates business and branch settings, detects stale edits and audits saves', async () => {
  const path = owner.path + '/settings'
  const read = async () =>
    storeSettings.parse(await (await send(path, owner.token)).json())
  const { business, branches } = await read()
  const local = owner.rows[0]!
  const profile = branches.find((b) => b.id === local.id)!
  const save = (data: object) => send(path, owner.token, data)
  const update = {
    scope: 'business',
    profile: { ...business, contactEmail: 'office@rackluno.test' },
    reason,
  }
  for (const actor of [other, manager, cashier]) {
    expect((await send(path, actor.token)).status).toBe(403)
    expect((await send(path, actor.token, update)).status).toBe(403)
  }
  expect((await save({ ...update, reason: ' ' })).status).toBe(400)
  expect((await save(update)).status).toBe(204)
  expect((await save(update)).status).toBe(412)
  const { id, ...fields } = profile
  const edit = {
    scope: 'branch',
    branchId: id,
    profile: { ...fields, address: 'Test Lane' },
    reason,
  }
  expect((await save({ ...edit, branchId: other.rows[0]!.id })).status).toBe(
    404,
  )
  expect(
    (await save({ ...edit, profile: { ...fields, name: owner.rows[1]!.name } }))
      .status,
  ).toBe(409)
  const pair = await Promise.all([save(edit), save(edit)])
  expect(pair.map((r) => r.status).sort()).toEqual([204, 412])
  const after = await read()
  expect(after.business.contactEmail).toBe(update.profile.contactEmail)
  expect(after.branches.find((b) => b.id === id)?.address).toBe('Test Lane')
  expect(after.branches.find((b) => b.id === owner.rows[1]!.id)).toEqual(
    branches.find((b) => b.id === owner.rows[1]!.id),
  )
  expect(
    await db.audit.count({
      where: {
        action: 'BRANCH_SETTINGS_CHANGED',
        businessId: local.businessId,
        branchId: id,
        reason,
      },
    }),
  ).toBe(1)
  expect(
    await db.audit.count({
      where: {
        action: 'BUSINESS_SETTINGS_CHANGED',
        businessId: local.businessId,
        branchId: null,
        reason,
      },
    }),
  ).toBe(1)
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
  const token = await tokenFor(input.email)
  const pos = owner.path + '/branches/' + input.branchId + '/pos'
  const products = pos + '/products'
  const item = {
    action: 'menu',
    name: crypto.randomUUID(),
    category: 'Drinks',
    thumbnail: 'auto',
    price: 1000,
  }
  expect(
    (await edit({ version: 1, role: 'STAFF', permissions: ['PRODUCTS'] }))
      .status,
  ).toBe(204)
  expect((await send(products, token)).status).toBe(200)
  expect((await send(products, token, item)).status).toBe(200)
  expect(
    (
      await send(
        other.path + '/branches/' + other.rows[0]!.id + '/pos/products',
        token,
        item,
      )
    ).status,
  ).toBe(403)
  expect((await send(pos, token, { action: 'open', opening: 0 })).status).toBe(
    403,
  )
  expect(
    (await edit({ version: 2, permissions: ['OPERATIONS', 'REGISTER_ADMIN'] }))
      .status,
  ).toBe(204)
  expect((await send(products, token)).status).toBe(403)
  expect((await send(products, token, item)).status).toBe(403)
  expect((await send(pos, token, item)).status).toBe(403)
  expect((await edit({ version: 3, branchIds: [] })).status).toBe(204)
  expect(await db.assignment.count({ where: { userId: user.userId } })).toBe(0)
  const audit = owner.path + '/audit'
  expect((await send(audit, token)).status).toBe(403)
  expect((await edit({ version: 4, permissions: ['AUDIT'] })).status).toBe(204)
  const visible = auditPage.parse(await (await send(audit, token)).json())
  expect(visible.events.length).toBeGreaterThan(0)
  expect(visible.events.every((e) => e.scope === owner.rows[0]!.name)).toBe(
    true,
  )
  for (const scope of ['global', owner.rows[1]!.id, other.rows[0]!.id]) {
    expect((await send(audit + '?scope=' + scope, token)).status).toBe(403)
  }
  expect((await edit({ version: 5, permissions: [] })).status).toBe(204)
  expect((await send(audit, token)).status).toBe(403)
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
  const catalog = async () =>
    catalogPlan
      .array()
      .parse(await (await send('/platform/plans', token)).json())
  const fields = {
    name,
    monthlyPrice: 12345,
    yearlyPrice: 110005,
    discount: 10,
    tableLimit: 1,
    branchLimit: 1,
    features: ['TIMERS', 'POS'],
    reason,
  }
  expect((await send('/platform/plans', owner.token, fields)).status).toBe(403)
  expect((await send('/platform/plans', token, fields)).status).toBe(204)
  const plans = await catalog()
  expect(plans.find((p) => p.name === 'Starter')).toMatchObject({
    monthlyPrice: 99900,
    branchLimit: 1,
    tableLimit: 5,
    features: ['TIMERS', 'POS'],
  })
  expect(plans.find((p) => p.name === 'Professional')).toMatchObject({
    monthlyPrice: 199900,
    branchLimit: 1,
    tableLimit: 15,
  })
  expect(plans.find((p) => p.name === 'Enterprise')).toMatchObject({
    monthlyPrice: 399900,
    branchLimit: null,
    tableLimit: null,
  })
  const planId = plans.find((p) => p.name === name)!.id
  const plan = {
    businessId,
    action: 'SUBSCRIBE',
    subscriptionStatus: 'ACTIVE',
    planId,
    planVersion: 0,
    cycle: 'MONTHLY',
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
  const update = {
    ...fields,
    monthlyPrice: 88888,
    existing: { id: planId, version: 0 },
  }
  expect((await send('/platform/plans', token, update)).status).toBe(204)
  expect((await send('/platform/plans', token, update)).status).toBe(409)
  plan.planVersion = 1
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
  expect(result.history).toHaveLength(4)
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
  expect(
    await save({
      ...plan,
      cycle: 'YEARLY',
      subscriptionVersion: 8,
      nextBill: '2028-02-29',
    }),
  ).toBe(204)
  expect(await save({ ...issue, subscriptionVersion: 9 })).toBe(204)
  const annual = (await read()).invoices[0]!
  expect(annual).toMatchObject({ cycle: 'YEARLY', amount: 99005 })
  expect(
    await save({
      businessId,
      invoiceId: annual.id,
      action: 'PAY',
      subscriptionVersion: 10,
    }),
  ).toBe(204)
  expect((await read()).nextBill).toBe('2029-02-28')

  const cookie = randomBytes(48).toString('hex')
  await db.authSession.create({
    data: {
      user: { connect: { email } },
      digest: createHash('sha256').update(cookie).digest('hex'),
      expiresAt: new Date(Date.now() + 60000),
    },
  })
  const actor = session.parse(
    await (await send('/auth/refresh', '', {}, 'refresh=' + cookie)).json(),
  ).accessToken
  const base = '/businesses/' + businessId
  const branches = base + '/branches'
  const createBranch = (name: string) => send(branches, actor, { name, reason })
  const local = branch.parse(await (await createBranch('First')).json())
  expect((await createBranch('Second')).status).toBe(422)
  const root = branches + '/' + local.id
  for (const suffix of ['/inventory', '/bookings'])
    expect((await send(root + suffix, actor)).status).toBe(403)
  expect(
    (
      await send(
        base +
          '/reports?from=2026-01-01&to=2026-01-01&interval=daily&costPercent=30',
        actor,
      )
    ).status,
  ).toBe(403)
  expect((await send(root + '/pos', actor)).status).toBe(200)
  const floor = async (data: object) =>
    (await send(root + '/floor', actor, { ...data, reason })).status
  const add = (name: string) =>
    floor({ action: 'add', name, category: 'VIP', hourly: 10000 })
  expect((await Promise.all([add('One'), add('Two')])).sort()).toEqual([
    204, 422,
  ])
  const table = async () =>
    floorSnapshot.parse(await (await send(root + '/floor', actor)).json())
      .tables[0]!
  const atLimit = async () =>
    floorSnapshot.parse(await (await send(root + '/floor', actor)).json())
      .tableLimitReached
  expect(await atLimit()).toBe(true)
  const first = await table()
  expect(
    await floor({
      action: 'archive',
      tableId: first.id,
      version: first.version,
      archived: true,
    }),
  ).toBe(204)
  expect(await atLimit()).toBe(false)
  expect(await add('Three')).toBe(204)
  expect(await atLimit()).toBe(true)
  expect(
    await floor({
      action: 'archive',
      tableId: first.id,
      version: first.version + 1,
      archived: false,
    }),
  ).toBe(422)
  const change = (version: number, features: string[]) =>
    send('/platform/plans', token, {
      ...fields,
      features,
      existing: { id: planId, version },
    })
  expect((await change(1, ['INVENTORY'])).status).toBe(204)
  expect((await send(root + '/pos', actor)).status).toBe(403)
  expect((await send(root + '/inventory', actor)).status).toBe(200)
  const act = async (action: string) => {
    const t = await table()
    return floor({
      action,
      tableId: t.id,
      version: t.version,
      sessionId: t.play?.id,
    })
  }
  expect(await act('start')).toBe(403)
  expect((await change(2, ['TIMERS'])).status).toBe(204)
  expect(await act('start')).toBe(204)
  expect((await change(3, [])).status).toBe(409)
  expect(await act('stop')).toBe(204)
  expect(await act('externalSettlement')).toBe(204)
  expect((await table()).play).toBeNull()
})

it('protects owners and isolates staff and customer status changes by business', async () => {
  const businessId = owner.path.split('/').pop()!
  const second = other.path.split('/').pop()!
  const email = crypto.randomUUID() + '@rackluno.test'
  const branchId = owner.rows[0]!.id
  const { userId } = staff.parse(
    await (
      await send(owner.path + '/users', owner.token, {
        email,
        branchId,
        password: crypto.randomUUID(),
        role: 'STAFF',
        reason,
      })
    ).json(),
  )
  const change = (actor: Login, active = false, version = 0, target = userId) =>
    send(actor.path + '/users/status', actor.token, {
      userId: target,
      active,
      version,
      reason,
    })
  const admin = await db.membership.findFirstOrThrow({
    where: { businessId, role: 'OWNER' },
  })
  expect((await change(owner, false, 0, admin.userId)).status).toBe(404)
  expect((await change(manager)).status).toBe(403)
  expect((await change(other)).status).toBe(404)
  const token = await tokenFor(email)
  const shift = await db.shift.create({
    data: { businessId, userId, branchId, opening: 0 },
  })
  const openBranches = async () =>
    directoryUser
      .array()
      .parse(await (await send(owner.path + '/users', owner.token)).json())
      .find((u) => u.userId === userId)?.openShiftBranchIds
  expect(await openBranches()).toEqual([branchId])
  expect((await change(owner)).status).toBe(409)
  await db.shift.update({
    where: { id: shift.id },
    data: { closedAt: new Date(), counted: 0 },
  })
  expect(await openBranches()).toEqual([])
  await db.membership.create({
    data: { businessId: second, userId, role: 'CUSTOMER', discountPercent: 12 },
  })
  expect((await change(owner)).status).toBe(204)
  expect((await change(owner, true)).status).toBe(409)
  expect((await send(owner.path + '/branches', token)).status).toBe(403)
  expect((await send(other.path + '/branches', token)).status).toBe(200)
  expect((await (await send('/me', token)).json()).memberships).toHaveLength(1)
  expect((await change(other)).status).toBe(204)
  expect((await send('/me', token)).status).toBe(401)
  expect((await change(owner, true, 1)).status).toBe(204)
  expect((await change(other, true, 1)).status).toBe(204)
  expect((await send('/me', token)).status).toBe(401)
  expect(
    await db.audit.count({
      where: {
        targetId: userId,
        reason,
        action: { in: ['ACCOUNT_ACTIVATED', 'ACCOUNT_DEACTIVATED'] },
      },
    }),
  ).toBe(4)
  expect(
    await db.membership.findFirst({ where: { businessId: second, userId } }),
  ).toMatchObject({ active: true, discountPercent: 12 })
})
it('changes and resets one account atomically and revokes all of its sessions', async () => {
  const email = crypto.randomUUID() + '@rackluno.test'
  const original = crypto.randomUUID()
  const result = await send(owner.path + '/users', owner.token, {
    email,
    password: original,
    role: 'STAFF',
    branchId: owner.rows[0]!.id,
    reason,
  })
  const { userId } = staff.parse(await result.json())
  const first = await tokenFor(email)
  const second = await tokenFor(email)
  const change = (currentPassword: string) =>
    send('/auth/change-password', first, {
      currentPassword,
      newPassword: changed,
    })
  const changed = crypto.randomUUID()
  const reset = async (token: string) =>
    send('/auth/reset-password', '', {
      token,
      newPassword: crypto.randomUUID(),
    })
  const issue = async (seconds: number) => {
    const value = randomBytes(48).toString('base64url')
    await db.user.update({
      where: { id: userId },
      data: {
        resetDigest: createHash('sha256').update(value).digest('hex'),
        resetExpiresAt: new Date(Date.now() + seconds * 1000),
      },
    })
    return value
  }
  expect(
    (
      await send('/auth/change-password', '', {
        currentPassword: original,
        newPassword: changed,
      })
    ).status,
  ).toBe(401)
  expect((await change('wrong')).status).toBe(403)
  const before = await issue(120)
  expect((await change(original)).status).toBe(204)
  expect((await reset(before)).status).toBe(400)
  for (const t of [first, second])
    expect((await send('/me', t)).status).toBe(401)
  const next = await tokenFor(email)
  expect((await reset(await issue(-15))).status).toBe(400)
  const valid = await issue(120)
  const attempts = await Promise.all([reset(valid), reset(valid)])
  expect(attempts.map((r) => r.status).sort()).toEqual([204, 400])
  expect((await reset(valid)).status).toBe(400)
  expect((await send('/me', next)).status).toBe(401)
  expect(
    await db.authSession.count({ where: { userId, revokedAt: null } }),
  ).toBe(0)
  expect(await db.accountEvent.count({ where: { userId } })).toBe(2)
})

it('revokes all devices and protects unrelated businesses and owners', async () => {
  const email = crypto.randomUUID() + '@rackluno.test'
  const branchId = owner.rows[0]!.id
  const { userId } = staff.parse(
    await (
      await send(owner.path + '/users', owner.token, {
        email,
        branchId,
        role: 'CASHIER',
        password: crypto.randomUUID(),
        reason,
      })
    ).json(),
  )
  const businessId = owner.rows[0]!.businessId
  const devices = async () =>
    Promise.all([sessionFor(email), sessionFor(email)])
  const denied = async (sessions: Awaited<ReturnType<typeof devices>>) => {
    for (const { token, cookie } of sessions) {
      expect((await send('/me', token)).status).toBe(401)
      expect((await send('/auth/refresh', '', {}, cookie)).status).toBe(401)
    }
  }
  const first = await devices()
  const path = '/auth/logout-all'
  expect((await send(path, '', {})).status).toBe(401)
  expect((await send(path, first[0].token, { userId })).status).toBe(400)
  const response = await send(path, first[0].token, {}, first[0].cookie)
  expect(response.status).toBe(204)
  expect(response.headers.get('set-cookie')?.startsWith('refresh=;')).toBe(true)
  await denied(first)
  expect(
    await db.accountEvent.count({ where: { userId, action: 'LOGOUT_ALL' } }),
  ).toBe(1)

  const second = await devices()
  const force = (actor: Login, target = userId, why = reason) =>
    send(actor.path + '/users/logout-all', actor.token, {
      userId: target,
      reason: why,
    })
  const admin = await db.membership.findFirstOrThrow({
    where: { businessId, role: 'OWNER' },
  })
  expect((await force(owner, admin.userId)).status).toBe(404)
  expect((await force(owner, userId, ' ')).status).toBe(400)
  expect((await force(manager)).status).toBe(403)
  expect((await force(other)).status).toBe(404)
  expect((await send('/me', second[0].token)).status).toBe(200)
  const shift = await db.shift.create({
    data: { userId, businessId, branchId, opening: 0 },
  })
  expect((await force(owner)).status).toBe(204)
  await denied(second)
  expect(
    await db.shift.findUniqueOrThrow({ where: { id: shift.id } }),
  ).toMatchObject({ closedAt: null })
  await db.shift.update({
    where: { id: shift.id },
    data: { closedAt: new Date(), counted: 0 },
  })
  expect(
    await db.audit.count({
      where: { businessId, targetId: userId, reason, action: 'FORCE_LOGOUT' },
    }),
  ).toBe(1)
  const current = await tokenFor(email)
  await db.membership.create({
    data: { businessId: other.rows[0]!.businessId, userId, role: 'CUSTOMER' },
  })
  expect((await force(owner)).status).toBe(404)
  expect((await force(other)).status).toBe(404)
  expect((await send('/me', current)).status).toBe(200)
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

it('requires confirmed payment and preserves only closeout after suspension', async () => {
  const admin = await tokenFor('platform@rackluno.test')
  const name = crypto.randomUUID()
  const email = name + '@rackluno.test'
  const save = (cmd: object) => send('/platform', admin, { ...cmd, reason })
  expect(
    (
      await save({
        action: 'CREATE',
        name,
        email,
        password: crypto.randomUUID(),
      })
    ).status,
  ).toBe(204)
  const actor = await tokenFor(email)
  const businessId = (await db.business.findFirstOrThrow({ where: { name } }))
    .id
  const billing = '/subscriptions/' + businessId
  const branches = '/businesses/' + businessId + '/branches'
  const read = async () =>
    ownerBilling.parse(await (await send(billing, actor)).json())
  expect((await send(branches, actor)).status).toBe(402)
  expect((await send(billing, other.token)).status).toBe(403)
  expect((await send(billing + '/closeout', other.token)).status).toBe(403)
  const initial = await read()
  const plan = initial.subscriptions.find((p) => p.name === 'Enterprise')!
  const request = {
    planId: plan.id,
    planVersion: plan.version,
    cycle: 'MONTHLY',
    subscriptionVersion: initial.subscriptionVersion,
  }
  expect((await send(billing + '/renew', other.token, request)).status).toBe(
    403,
  )
  expect((await send(billing + '/renew', actor, request)).status).toBe(204)
  expect((await send(billing + '/renew', actor, request)).status).toBe(409)
  expect((await send(branches, actor)).status).toBe(402)
  const pending = await read()
  const payment = {
    action: 'PAY',
    businessId,
    invoiceId: pending.invoices[0]!.id,
    subscriptionVersion: pending.subscriptionVersion,
  }
  expect((await send('/platform', actor, { ...payment, reason })).status).toBe(
    403,
  )
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  const reference = crypto.randomUUID()
  async function upload(
    version: number,
    token = actor,
    bytes = png,
    invoiceId = payment.invoiceId,
  ) {
    const form = new FormData()
    form.set('reference', reference)
    form.set('method', 'GCash')
    form.set('subscriptionVersion', String(version))
    form.set(
      'screenshot',
      new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
      'proof.png',
    )
    const result = await fetch(
      base + billing + '/invoices/' + invoiceId + '/proofs',
      {
        method: 'POST',
        body: form,
        headers: {
          Origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
          'X-RackLuno': '1',
          Authorization: 'Bearer ' + token,
        },
      },
    )
    return result.status
  }
  const version = pending.subscriptionVersion
  expect(await upload(version, other.token)).toBe(403)
  expect(await upload(version, actor, Buffer.from('<svg/>'))).toBe(400)
  expect(await upload(version, actor, Buffer.alloc(5242881))).toBe(413)
  expect(
    (await Promise.all([upload(version), upload(version)])).sort(),
  ).toEqual([204, 409])
  const submitted = await read()
  const bill = submitted.invoices[0]!
  expect(bill).toMatchObject({
    status: 'OPEN',
    proof: { status: 'PENDING', method: 'GCash' },
  })
  expect(submitted.access.allowed).toBe(false)
  const proofPath = '/platform/proofs/' + bill.proof!.id
  for (const token of [other.token, actor])
    expect((await send(proofPath, token)).status).toBe(403)
  const image = await (await send(proofPath, admin)).json()
  expect(image.reference === reference).toBe(true)
  expect(image.jpeg.startsWith('/9j/')).toBe(true)
  const review = {
    ...payment,
    subscriptionVersion: submitted.subscriptionVersion,
  }
  expect((await save(review)).status).toBe(409)
  expect((await save({ ...review, action: 'VOID' })).status).toBe(409)
  const reject = { ...review, action: 'REJECT', proofId: bill.proof!.id }
  expect((await send('/platform', actor, { ...reject, reason })).status).toBe(
    403,
  )
  expect((await save(reject)).status).toBe(204)
  const rejected = await read()
  expect(rejected.invoices[0]).toMatchObject({
    status: 'OPEN',
    proof: { status: 'REJECTED', rejection: reason },
  })
  expect(await upload(rejected.subscriptionVersion)).toBe(204)
  const again = await read()
  const approve = {
    ...review,
    action: 'APPROVE',
    subscriptionVersion: again.subscriptionVersion,
    proofId: again.invoices[0]!.proof!.id,
  }
  expect((await save({ ...approve, proofId: reject.proofId })).status).toBe(409)
  const results = await Promise.all([save(approve), save(approve)])
  expect(results.map((r) => r.status).sort()).toEqual([204, 409])
  expect((await read()).invoices[0]).toMatchObject({
    status: 'PAID',
    proof: { status: 'APPROVED' },
  })
  expect(await upload((await read()).subscriptionVersion)).toBe(409)
  const branchId = branch.parse(
    await (await send(branches, actor, { name, reason })).json(),
  ).id
  const root = branches + '/' + branchId
  const pos = (cmd: object) => send(root + '/pos', actor, cmd)
  const floor = (cmd: object) =>
    send(root + '/floor', actor, { ...cmd, reason })
  expect((await pos({ action: 'open', opening: 0 })).status).toBe(200)
  expect(
    (
      await floor({
        action: 'add',
        name: 'Test',
        category: 'VIP',
        hourly: 10000,
      })
    ).status,
  ).toBe(204)
  const t = floorSnapshot.parse(
    await (await send(root + '/floor', actor)).json(),
  ).tables[0]!
  const start = { action: 'start', tableId: t.id, version: t.version }
  expect((await floor(start)).status).toBe(204)
  const active = await read()
  expect(
    (
      await save({
        ...request,
        action: 'SUBSCRIBE',
        businessId,
        subscriptionStatus: 'PAUSED',
        nextBill: active.nextBill,
        subscriptionVersion: active.subscriptionVersion,
      })
    ).status,
  ).toBe(204)
  expect((await send(root + '/floor', actor)).status).toBe(402)
  expect((await floor(start)).status).toBe(402)
  expect((await pos({ action: 'menu', name: 'Test', price: 100 })).status).toBe(
    402,
  )
  const work = async () =>
    closeout.parse(await (await send(billing + '/closeout', actor)).json())
  const row = (await work())[0]!
  const shiftId = row.shift!.id
  const play = row.sessions[0]!
  const target = { tableId: t.id, sessionId: play.sessionId }
  expect(
    (await floor({ ...target, action: 'stop', version: play.version })).status,
  ).toBe(204)
  const stopped = (await work())[0]!.sessions[0]!
  const amount = stopped.fee
  expect(
    (
      await pos({
        ...target,
        version: stopped.version,
        shiftId,
        action: 'checkout',
        checkoutKey: crypto.randomUUID(),
        payments: amount ? [{ method: 'CASH', amount }] : [],
      })
    ).status,
  ).toBe(200)
  expect(
    (await pos({ action: 'close', shiftId, counted: amount })).status,
  ).toBe(200)
  expect((await pos({ action: 'open', opening: 0 })).status).toBe(402)
  expect(await work()).toEqual([])
  for (const role of ['CUSTOMER', 'CASHIER'] as const) {
    const email = crypto.randomUUID() + '@rackluno.test'
    await db.membership.create({
      data: {
        business: { connect: { id: businessId } },
        role,
        user: { create: { email, passwordHash: 'disabled' } },
      },
    })
    const restricted = await tokenFor(email)
    expect((await send(billing, restricted)).status).toBe(403)
    const close = await send(billing + '/closeout', restricted)
    if (role === 'CUSTOMER') expect(close.status).toBe(403)
    else expect(await close.json()).toEqual([])
    for (const path of [branches, root + '/pos'])
      expect((await send(path, restricted)).status).toBe(402)
  }
  const expired = {
    ...request,
    action: 'SUBSCRIBE',
    businessId,
    subscriptionStatus: 'ACTIVE',
    nextBill: '2020-01-01',
    subscriptionVersion: (await read()).subscriptionVersion,
  }
  expect((await save(expired)).status).toBe(204)
  const due = await read()
  expect(due.access.state).toBe('EXPIRED')
  expect(
    (
      await send(billing + '/renew', actor, {
        ...request,
        subscriptionVersion: due.subscriptionVersion,
      })
    ).status,
  ).toBe(204)
  const overdue = await read()
  expect(overdue.access.state).toBe('OVERDUE')
  expect(
    await upload(
      overdue.subscriptionVersion,
      actor,
      png,
      overdue.invoices[0]!.id,
    ),
  ).toBe(409)
  expect(
    (
      await save({
        ...payment,
        invoiceId: overdue.invoices[0]!.id,
        subscriptionVersion: overdue.subscriptionVersion,
      })
    ).status,
  ).toBe(204)
  expect((await send(root + '/floor', actor)).status).toBe(200)
})

it('keeps business audit pages scoped, ordered and distinct from platform activity', async () => {
  const ownerToken = await tokenFor('owner@rackluno.test')
  const url = owner.path + '/audit'
  for (const actor of [cashier, manager, other])
    expect((await send(url, actor.token)).status).toBe(403)
  expect(
    (await send(url, await tokenFor('customer@rackluno.test'))).status,
  ).toBe(403)
  expect(
    (await send(url + '?scope=' + other.rows[0]!.id, ownerToken)).status,
  ).toBe(403)
  expect((await send(url + '?from=2026-02-30', ownerToken)).status).toBe(400)
  expect((await send(url, ownerToken, {})).status).toBe(404)
  const { businessId, id: branchId } = owner.rows[0]!
  const actorId = (
    await db.user.findUniqueOrThrow({ where: { email: 'owner@rackluno.test' } })
  ).id
  const marker = crypto.randomUUID()
  const record = {
    businessId,
    actorId,
    branchId,
    action: 'TEST_AUDIT',
    reason: marker,
    at: new Date('2026-02-28T16:00:00.000Z'),
  }
  const ids = Array.from({ length: 27 }, () => crypto.randomUUID())
    .sort()
    .reverse()
  await db.audit.createMany({
    data: [
      ...ids.map((id) => ({ ...record, id })),
      { ...record, branchId: null },
      { ...record, at: new Date('2026-02-28T15:59:59.999Z') },
      { ...record, at: new Date('2026-03-01T16:00:00.000Z') },
      { ...record, action: 'TESTXAUDIT' },
    ],
  })
  const read = async (params: Record<string, string>) => {
    const query = new URLSearchParams({
      scope: branchId,
      actor: 'OWNER@',
      action: 'test_audit',
      search: marker,
      from: '2026-03-01',
      to: '2026-03-01',
      ...params,
    })
    return auditPage.parse(
      await (await send(url + '?' + query, ownerToken)).json(),
    )
  }
  const first = await read({})
  expect(first.more).toBe(true)
  expect(first.events).toHaveLength(25)
  const last = first.events.at(-1)!
  const second = await read({ before: last.at, beforeId: last.id })
  expect(second.more).toBe(false)
  expect([...first.events, ...second.events].map((e) => e.id)).toEqual(ids)
  expect((await read({ scope: 'global' })).events).toHaveLength(1)
  const platform = '/platform/audit'
  expect((await send(platform, ownerToken)).status).toBe(403)
  const admin = await tokenFor('platform@rackluno.test')
  const data = auditPage.parse(
    await (await send(platform + '?search=' + marker, admin)).json(),
  )
  expect(data.events).toEqual([])
})
