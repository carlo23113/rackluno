import { z } from 'zod'

export const weekdays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const day = z
  .discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('closed') }),
    z.strictObject({ mode: z.literal('allDay') }),
    z.strictObject({ mode: z.literal('custom'), opens: time, closes: time }),
  ])
  .refine((value) => value.mode !== 'custom' || value.opens !== value.closes)
export const operatingHours = z.array(day).length(7)
export type OperatingHours = z.infer<typeof operatingHours>
export const allDayHours = (): OperatingHours =>
  weekdays.map(() => ({ mode: 'allDay' }))
export const outsideHours = 'Choose a time within branch operating hours.'
const minute = 60000
const dayMs = 1440 * minute
const offset = 480 * minute
const minutes = (clock: string) =>
  Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3))
export type OpenRange = { start: number; end: number }

// Manila uses UTC+8 year-round. Include yesterday for overnight carry and
// one full repeat to find the first gap, even across Sunday midnight.
export function openRanges(
  hours: OperatingHours | null,
  at: number,
): OpenRange[] {
  if (!hours) return [{ start: -Infinity, end: Infinity }]
  const today = Math.floor((at + offset) / dayMs) * dayMs - offset
  const weekday = (new Date(today + offset).getUTCDay() + 6) % 7
  const ranges: OpenRange[] = []
  for (let i = -1; i <= 7; i++) {
    const rule = hours[(weekday + i + 7) % 7]!
    if (rule.mode === 'closed') continue
    const midnight = today + i * dayMs
    const start =
      midnight + (rule.mode === 'allDay' ? 0 : minutes(rule.opens) * minute)
    let end =
      midnight +
      (rule.mode === 'allDay' ? dayMs : minutes(rule.closes) * minute)
    if (end <= start) end += dayMs
    const last = ranges.at(-1)
    if (last && start <= last.end) last.end = Math.max(last.end, end)
    else ranges.push({ start, end })
  }
  return ranges
}
export function closingTime(
  hours: OperatingHours | null,
  at: number,
): number | null {
  const range = openRanges(hours, at).find((r) => r.start <= at && at < r.end)
  if (!range) return null
  return range.end - at >= 7 * dayMs ? Infinity : range.end
}
export function withinHours(
  hours: OperatingHours | null,
  from: number,
  to: number,
) {
  const close = closingTime(hours, from)
  return close !== null && from < to && to <= close
}

export function hoursLabel(hours: OperatingHours) {
  const groups: { first: number; last: number; text: string }[] = []
  hours.forEach((rule, i) => {
    const text =
      rule.mode === 'closed'
        ? 'Closed'
        : rule.mode === 'allDay'
          ? '24 hours'
          : rule.opens +
            '–' +
            rule.closes +
            (rule.closes < rule.opens ? ' (+1 day)' : '')
    const last = groups.at(-1)
    if (last?.text === text) last.last = i
    else groups.push({ first: i, last: i, text })
  })
  return groups
    .map(({ first, last, text }) => {
      const span =
        first === 0 && last === 6
          ? 'Daily'
          : weekdays[first]!.slice(0, 3) +
            (first === last ? '' : '–' + weekdays[last]!.slice(0, 3))
      return span + ' ' + text
    })
    .join(' · ')
}
