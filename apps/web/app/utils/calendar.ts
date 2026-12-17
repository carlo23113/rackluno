import type { CalendarDay } from '@rackluno/shared'

export const minute = 60_000
export const slotLength = 30 * minute
export const manilaTime = (ms: number) =>
  new Date(ms + 8 * 60 * minute).toISOString().slice(0, 16)
export const manilaDay = (ms: number) => manilaTime(ms).slice(0, 10)
export const dayStart = (day: string) => Date.parse(day + 'T00:00:00+08:00')
export const moveDay = (day: string, n: number) =>
  manilaDay(dayStart(day) + n * 86400000)
type Table = CalendarDay['tables'][number]
export interface Part {
  label:
    | 'Available'
    | 'Reserved'
    | 'Checked in'
    | 'Maintenance'
    | 'Past'
    | 'In use'
    | 'Walk-in'
    | 'Now'
  start: number
  end: number
}

// The grid uses half hours, but the reservation API accepts arbitrary times.
// Keep both sides of a partial reservation visible and offer only whole minutes.
export function slotParts(table: Table, start: number, now: number) {
  const end = start + slotLength
  const parts: Part[] = []
  let cursor = start
  function free(stop: number) {
    if (stop <= cursor) return
    const walk = table.walkIn
    if (!walk) return gap(stop)
    const from = Math.max(cursor, Date.parse(walk.startsAt))
    const until = Math.min(stop, walk.endsAt ? Date.parse(walk.endsAt) : stop)
    if (from >= until) return gap(stop)
    gap(from)
    parts.push({ label: 'Walk-in', start: from, end: until })
    cursor = until
    gap(stop)
  }
  function gap(stop: number) {
    if (stop <= cursor) return
    const first = Math.max(
      Math.ceil(cursor / minute) * minute,
      (Math.floor(now / minute) + 1) * minute,
    )
    const last = Math.floor(stop / minute) * minute
    let label: Part['label'] = 'Available'
    if (stop <= now) label = 'Past'
    else if (table.maintenance) label = 'Maintenance'
    else if (cursor <= now && table.occupied && !table.walkIn) label = 'In use'
    else if (first >= last) label = 'Now'
    if (label === 'Available') parts.push({ start: first, end: last, label })
    else if (label !== 'Now' || cursor <= now)
      parts.push({ start: cursor, end: stop, label })
  }
  for (const reservation of table.reservations) {
    const from = Date.parse(reservation.startsAt),
      to = Date.parse(reservation.endsAt)
    if (to <= start) continue
    if (from >= end) break
    free(from)
    parts.push({
      start: Math.max(from, start),
      end: Math.min(to, end),
      label: reservation.checkedIn ? 'Checked in' : 'Reserved',
    })
    cursor = to
  }
  free(end)
  return parts
}
