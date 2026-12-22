import { ForbiddenException } from '@nestjs/common'
import type { Prisma } from '@rackluno/database'

type Tx = Prisma.TransactionClient
export async function authorizePlatform(tx: Tx, id: string) {
  const user = await tx.user.findUnique({
    where: { id },
    select: { platformOwner: true },
  })
  if (!user?.platformOwner) throw new ForbiddenException()
}
