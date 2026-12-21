import { PrismaClient, type Role } from '@prisma/client'
import { hash, argon2id } from 'argon2'

const db = new PrismaClient()
async function seed() {
  const password = process.env.DEMO_PASSWORD
  if (
    process.env.NODE_ENV === 'production' ||
    !password ||
    password.length < 16
  )
    throw new Error(
      'Development only. Set DEMO_PASSWORD (16 or more characters).',
    )
  // Never elevate an existing account that happens to use the demo address.
  const email = 'platform@rackluno.test'
  await db.user.upsert({
    where: { email },
    create: {
      email,
      passwordHash: await hash(password, { type: argon2id }),
      platformOwner: true,
    },
    update: {},
  })
  if (process.argv.includes('--platform-only')) return
  const teams: [string, string[], [string, Role][]][] = [
    [
      'Corner Pocket',
      ['Makati', 'Pasig'],
      [
        ['owner', 'OWNER'],
        ['manager', 'MANAGER'],
        ['cashier', 'CASHIER'],
        ['customer', 'CUSTOMER'],
      ],
    ],
    [
      'Blue Chalk',
      ['Cebu'],
      [
        ['other', 'OWNER'],
        ['staff', 'STAFF'],
      ],
    ],
  ]
  for (const [index, [name, locations, people]] of teams.entries()) {
    const businessId = '10000000-0000-4000-8000-00000000000' + index
    await db.business.upsert({
      where: { id: businessId },
      create: {
        id: businessId,
        name,
        planId: '10000000-0000-4000-8000-000000000103',
        plan: 'Enterprise',
        monthlyPrice: 399900,
        subscriptionStatus: 'TRIAL',
        nextBill: new Date(Date.now() + 30 * 86400000).toLocaleDateString(
          'sv-SE',
          { timeZone: 'Asia/Manila' },
        ),
      },
      update: {},
    })
    const branches = []
    for (const name of locations) {
      branches.push(
        await db.branch.upsert({
          where: { businessId_name: { businessId, name } },
          create: { name, businessId },
          update: {},
        }),
      )
    }
    for (const { id: branchId } of branches) {
      for (const [name, hourly] of [
        ['Standard', 20000],
        ['Premium', 30000],
      ] as const) {
        await db.tableCategory.upsert({
          where: { businessId_branchId_name: { businessId, branchId, name } },
          create: { businessId, branchId, name, hourly },
          update: {},
        })
      }
      for (let number = 1; number <= 6; number++) {
        const name = 'Table ' + String(number).padStart(2, '0')
        const premium = number > 4
        await db.floorTable.upsert({
          where: { businessId_branchId_name: { businessId, branchId, name } },
          create: {
            businessId,
            branchId,
            name,
            category: premium ? 'Premium' : 'Standard',
            hourly: premium ? 30000 : 20000,
          },
          update: {},
        })
      }
    }
    for (const [login, role] of people) {
      const email = login + '@rackluno.test'
      const { id: userId } = await db.user.upsert({
        where: { email },
        create: {
          email,
          passwordHash: await hash(password, { type: argon2id }),
        },
        update: {},
      })
      const membership = await db.membership.upsert({
        where: { businessId_userId: { businessId, userId } },
        create: {
          businessId,
          userId,
          role,
          discountPercent: role === 'CUSTOMER' ? 10 : 0,
        },
        update: {},
      })
      if (
        !membership.customPermissions &&
        role !== 'OWNER' &&
        role !== 'CUSTOMER'
      ) {
        for (const branch of branches.slice(0, role === 'MANAGER' ? 2 : 1)) {
          const data = { businessId, userId, branchId: branch.id }
          await db.assignment.upsert({
            where: { businessId_userId_branchId: data },
            create: data,
            update: {},
          })
        }
      }
    }
    const { userId: actorId } = await db.membership.findFirstOrThrow({
      where: { businessId, role: 'OWNER' },
    })
    for (const { id: branchId } of branches) {
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Branch" WHERE id=${branchId} AND "businessId"=${businessId} FOR UPDATE`
        for (const [name, price] of [
          ['Iced tea', 3500],
          ['Bottled water', 2500],
          ['Fries', 7500],
          ['Club sandwich', 12000],
        ] as const) {
          const item = await tx.menuItem.upsert({
            where: { businessId_branchId_name: { businessId, branchId, name } },
            create: { businessId, branchId, name, price },
            update: {},
          })
          // Initialize demo stock only once, even if the last unit is sold later.
          if (
            item.onHand !== 0 ||
            (await tx.stockMovement.findFirst({
              where: { businessId, branchId, itemId: item.id },
            }))
          )
            continue
          const reason = 'Initial demo stock'
          await tx.menuItem.update({
            where: { businessId, branchId, id: item.id },
            data: { onHand: 24 },
          })
          const movement = await tx.stockMovement.create({
            data: {
              businessId,
              branchId,
              itemId: item.id,
              actorId,
              kind: 'ADJUSTMENT',
              reason,
              delta: 24,
              balance: 24,
            },
          })
          await tx.audit.create({
            data: {
              businessId,
              branchId,
              actorId,
              action: 'STOCK_ADJUST',
              targetId: movement.id,
              reason,
            },
          })
        }
      })
    }
  }
}
seed().finally(() => db.$disconnect())
