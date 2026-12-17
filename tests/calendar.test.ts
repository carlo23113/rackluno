import { it, expect } from 'vitest'
import { calendarQuery, type CalendarDay } from '@rackluno/shared'
import {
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
