import type { DisplayTable } from '@rackluno/shared'

export function displayClock(
  table: DisplayTable,
  serverTime: number,
  delta: number,
) {
  const remaining =
    table.endsAt === null ? null : table.endsAt - serverTime - delta
  const expired = remaining !== null && remaining <= 0
  const finished = expired && !table.overtime
  const running = table.status === 'Playing'
  const extra = running ? Math.max(0, finished ? delta + remaining : delta) : 0
  return {
    ...table,
    activeMs: table.activeMs === null ? null : table.activeMs + extra,
    status: finished
      ? 'Finishing'
      : expired && running
        ? 'Overtime'
        : table.status,
    remaining: finished ? null : remaining,
  }
}
