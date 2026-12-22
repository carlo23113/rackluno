import { it, expect } from 'vitest'
import {
  allDayHours,
  closingTime,
  openRanges,
  withinHours,
  operatingHours,
  hoursLabel,
  calendarQuery,
  type CalendarDay,
} from '@rackluno/shared'
import {
  calendarHours,
  minute,
  manilaTime,
  moveDay,
  dayStart,
  slotParts,
} from '../apps/web/app/utils/calendar'
const start = dayStart('2026-12-31')
const iso = (m: number) => new Date(start + minute * m).toISOString()
const table: CalendarDay['tables'][number] = {
  id: crypto.randomUUID(),
  name: 'A',
  category: 'Standard',
  maintenance: false,
  reservations: [],
}
it('uses Manila calendar dates through midnight and year boundaries', () => {
  expect(manilaTime(start)).toBe('2026-12-31T00:00')
  expect(manilaTime(start + 1440 * minute)).toBe('2027-01-01T00:00')
  expect(moveDay('2027-01-01', -1)).toBe('2026-12-31')
  expect(calendarQuery.safeParse({ date: '2026-02-29' }).success).toBe(false)
})
it('clips overnight and adjacent bookings and preserves both partial gaps', () => {
  const parts = slotParts(
    {
      ...table,
      reservations: [
        { startsAt: iso(-45), endsAt: iso(5), checkedIn: true },
        { startsAt: iso(10), endsAt: iso(15) },
        { startsAt: iso(15), endsAt: iso(20) },
        { startsAt: iso(30), endsAt: iso(60) },
      ],
    },
    start,
    start - minute,
  )
  expect(
    parts.map((p) => [
      p.label,
      (p.start - start) / minute,
      (p.end - start) / minute,
    ]),
  ).toEqual([
    ['Checked in', 0, 5],
    ['Available', 5, 10],
    ['Reserved', 10, 15],
    ['Reserved', 15, 20],
    ['Available', 20, 30],
  ])
})
it('limits availability to future minutes and separates live occupancy from later slots', () => {
  const now = start + minute * 4
  const busy = { ...table, occupied: true }
  expect(slotParts(table, start, now)[0]?.start).toBe(start + minute * 5)
  expect(slotParts(busy, start, now)[0]?.label).toBe('In use')
  expect(slotParts(busy, start + 30 * minute, now)[0]?.label).toBe('Available')
  expect(slotParts({ ...table, maintenance: true }, start, now)[0]?.label).toBe(
    'Maintenance',
  )
  expect(slotParts(table, start, now + 30 * minute)[0]?.label).toBe('Past')
})

it('splits exact walk-ins across half hours and preserves the remaining gap', () => {
  const walk = {
    ...table,
    occupied: true,
    walkIn: { startsAt: iso(12), endsAt: iso(72) },
  }
  const now = start + minute * 15
  expect(slotParts(walk, start, now).map((p) => p.label)).toEqual([
    'Past',
    'Walk-in',
  ])
  expect(slotParts(walk, start + 30 * minute, now).map((p) => p.label)).toEqual(
    ['Walk-in'],
  )
  expect(slotParts(walk, start + 60 * minute, now)).toEqual([
    { label: 'Walk-in', start: start + 60 * minute, end: start + 72 * minute },
    {
      label: 'Available',
      start: start + 72 * minute,
      end: start + 90 * minute,
    },
  ])
  expect(
    slotParts(
      { ...walk, walkIn: { startsAt: iso(12), endsAt: null } },
      start + 120 * minute,
      now,
    )[0]?.label,
  ).toBe('Walk-in')
})

it('handles overnight Manila hours on weekly boundaries and adjacent openings', () => {
  const monday = dayStart('2027-01-04')
  const week = allDayHours()
  expect(closingTime(week, monday)).toBe(Infinity)
  expect(closingTime(null, monday)).toBe(Infinity)
  week[6] = { mode: 'custom', opens: '18:00', closes: '02:00' }
  week[0] = { mode: 'closed' }
  expect(closingTime(week, monday)).toBe(monday + 120 * minute)
  expect(closingTime(week, monday + 120 * minute)).toBeNull()
  expect(withinHours(week, monday - 360 * minute, monday + 120 * minute)).toBe(
    true,
  )
  expect(
    withinHours(week, monday - 360 * minute, monday + 120 * minute + 1),
  ).toBe(false)
  week[0] = { mode: 'custom', opens: '02:00', closes: '05:00' }
  expect(withinHours(week, monday - minute, monday + 300 * minute)).toBe(true)
  expect(hoursLabel(week)).toContain('Sun 18:00–02:00 (+1 day)')
  expect(withinHours(week, monday, monday + 1441 * minute)).toBe(false)
})
it('splits partial slots at opening, closing and held reservations', () => {
  const hours = allDayHours()
  hours[3] = { mode: 'custom', opens: '00:07', closes: '00:23' }
  const ranges = openRanges(hours, start)
  const parts = slotParts(
    { ...table, reservations: [{ startsAt: iso(24), endsAt: iso(27) }] },
    start,
    start - minute,
    ranges,
  )
  expect(
    parts.map((p) => [
      p.label,
      (p.start - start) / minute,
      (p.end - start) / minute,
    ]),
  ).toEqual([
    ['Closed', 0, 7],
    ['Available', 7, 23],
    ['Closed', 23, 24],
    ['Reserved', 24, 27],
    ['Closed', 27, 30],
  ])
})
it('rejects malformed schedules and ambiguous full-day windows', () => {
  const week = allDayHours()
  expect(operatingHours.safeParse(week.slice(1)).success).toBe(false)
  for (const closes of ['09:00', '24:01', '9:10', '12:60']) {
    week[0] = { mode: 'custom', opens: '09:00', closes }
    expect(operatingHours.safeParse(week).success).toBe(false)
  }
})

it('limits Monday closures to Monday across all 336 half-hour slots', () => {
  const hours = allDayHours()
  hours[0] = { mode: 'custom', opens: '09:00', closes: '22:00' }
  for (let day = 0; day < 7; day++) {
    const date = moveDay('2026-12-28', day)
    const { label, ranges } = calendarHours(hours, date)
    expect(label).toBe(day === 0 ? '09:00–22:00' : 'Open 24 hours')
    for (let slot = 0; slot < 48; slot++) {
      const from = dayStart(date) + slot * 30 * minute
      const end = from + 30 * minute
      const open = day !== 0 || (slot >= 18 && slot < 44)
      expect(slotParts(table, from, start - 7 * 86400000, ranges)).toEqual([
        { label: open ? 'Available' : 'Closed', start: from, end },
      ])
      expect(withinHours(hours, from, end)).toBe(open)
    }
  }
})
it('clips an overnight window to the date without hiding the next opening', () => {
  const week = allDayHours()
  week[6] = { mode: 'custom', opens: '18:00', closes: '02:00' }
  week[0] = { mode: 'custom', opens: '09:00', closes: '22:00' }
  expect(calendarHours(week, '2027-01-04').label).toBe(
    '00:00–02:00 · 09:00–22:00',
  )
  expect(calendarHours(week, '2027-01-03').label).toBe('18:00–24:00')
})
