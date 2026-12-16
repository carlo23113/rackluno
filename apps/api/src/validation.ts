import { BadRequestException } from '@nestjs/common'
import type { Schema } from '@rackluno/shared'

export function parse<T>(schema: Schema<T>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) throw new BadRequestException('Invalid input')
  return result.data
}
