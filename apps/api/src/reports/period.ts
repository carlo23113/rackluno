import type { ReportQuery } from '@rackluno/shared'

const hour = 3600000
const day = 24 * hour
// Supported report dates use Philippine Standard Time throughout the year.
const offset = 8 * hour
export const localDate = (ms: number) =>
  new Date(ms + offset).toISOString().slice(0, 10)
export const midnight = (iso: string) => Date.parse(iso + 'T00:00:00+08:00')

export function range(query: ReportQuery, now: Date) {
  return {
    start: midnight(query.from),
    end: Math.min(midnight(query.to) + day, now.getTime()),
  }
}

export function periods(query: ReportQuery, now: Date) {
  const { start, end } = range(query, now)
  const slices: { start: string; end: string; duration: number }[] = []
  const byDay = new Map<string, number>()
  for (let cursor = start; cursor <= midnight(query.to); cursor += day) {
    const date = localDate(cursor)
    const calendar = new Date(cursor + offset)
    if (
      !slices.length ||
      query.interval === 'daily' ||
      (query.interval === 'weekly' && calendar.getUTCDay() === 1) ||
      (query.interval === 'monthly' && calendar.getUTCDate() === 1)
    ) {
      slices.push({ start: date, end: date, duration: 0 })
    }
    const current = slices[slices.length - 1]!
    current.end = date
    current.duration += Math.max(0, Math.min(cursor + day, end) - cursor)
    byDay.set(date, slices.length - 1)
  }
  return { start, end, slices, index: (date: string) => byDay.get(date)! }
}

export interface Play {
  branchId: string
  startedAt: Date
  stoppedAt: Date | null
  plannedEnd?: Date | null
  overtime?: boolean
  pauses: { startedAt: Date; endedAt: Date | null }[]
}

// Clip first, then split at hour boundaries. Paused time contributes to no bucket.
export function forActiveHours(
  play: Play,
  start: number,
  end: number,
  add: (at: number, hour: number, ms: number) => void,
) {
  let cursor = Math.max(start, play.startedAt.getTime())
  const until = Math.min(
    end,
    (play.stoppedAt ?? (play.overtime ? null : play.plannedEnd))?.getTime() ??
      end,
  )
  function count(stop: number) {
    while (cursor < stop) {
      const boundary = Math.min(stop, (Math.floor(cursor / hour) + 1) * hour)
      add(cursor, Math.floor((cursor + offset) / hour) % 24, boundary - cursor)
      cursor = boundary
    }
  }
  for (const pause of play.pauses) {
    count(Math.min(until, pause.startedAt.getTime()))
    cursor = Math.max(cursor, pause.endedAt?.getTime() ?? until)
    if (cursor >= until) return
  }
  count(until)
}
