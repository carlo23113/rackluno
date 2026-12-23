import { ConflictException, NotFoundException } from '@nestjs/common'
import { Prisma } from '@rackluno/database'
import type { InventoryCommand } from '@rackluno/shared'
import type { Scope } from '../floor/access'

type Tx = Prisma.TransactionClient
type SupplierCommand = Extract<
  InventoryCommand,
  {
    action:
      | 'addSupplier'
      | 'editSupplier'
      | 'archiveSupplier'
      | 'assignSupplier'
  }
>

export async function activeSupplier(tx: Tx, scope: Scope, id: string) {
  const supplier = await tx.supplier.findFirst({
    where: { ...scope, id, archived: false },
    select: { name: true },
  })
  if (!supplier) throw new NotFoundException()
  return supplier
}

// Runs under the same branch lock as deliveries, so archiving cannot race a new link.
export async function changeSupplier(
  tx: Tx,
  scope: Scope,
  cmd: SupplierCommand,
) {
  if (cmd.action === 'assignSupplier') {
    const where = { ...scope, id: cmd.itemId, archived: false }
    const item = await tx.menuItem.findFirst({
      where,
      select: { supplierId: true },
    })
    if (!item) throw new NotFoundException()
    if (cmd.supplierId) await activeSupplier(tx, scope, cmd.supplierId)
    if (item.supplierId === cmd.supplierId)
      return { id: cmd.itemId, replay: true }
    if (item.supplierId !== cmd.previous) throw new ConflictException()
    await tx.menuItem.update({
      where,
      data: { supplierId: cmd.supplierId },
      select: { id: true },
    })
    return { id: cmd.itemId, replay: false }
  }
  const fields = (
    cmd: Extract<SupplierCommand, { action: 'addSupplier' | 'editSupplier' }>,
  ) => ({
    name: cmd.name,
    contact: cmd.contact,
    phone: cmd.phone,
    email: cmd.email,
    address: cmd.address,
    notes: cmd.notes,
  })
  try {
    if (cmd.action === 'addSupplier') {
      const row = await tx.supplier.create({
        data: { ...scope, ...fields(cmd) },
        select: { id: true },
      })
      return { id: row.id, replay: false }
    }
    const details =
      cmd.action === 'archiveSupplier'
        ? { archived: cmd.archived }
        : fields(cmd)
    const where = { ...scope, id: cmd.supplierId }
    const current = await tx.supplier.findFirst({
      where,
      select: { archived: true, version: true },
    })
    if (!current) throw new NotFoundException()
    if (
      current.version !== cmd.version ||
      current.archived !== (cmd.action === 'archiveSupplier' && !cmd.archived)
    )
      throw new ConflictException()
    await tx.supplier.update({
      where,
      data: { ...details, version: { increment: 1 } },
    })
    return { id: cmd.supplierId, replay: false }
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    )
      throw new ConflictException()
    throw error
  }
}
