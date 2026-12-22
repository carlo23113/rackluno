import {
  pricingRules,
  pricingSnapshot,
  type PricingSnapshot,
} from '@rackluno/shared'
export interface Timeline {
  pricing?: unknown
  overtime?: boolean
  plannedEnd?: Date | null
  discountPercent?: number
  startedAt: Date
  stoppedAt: Date | null
  hourly: number
  pauses: ReadonlyArray<{ startedAt: Date; endedAt: Date | null }>
}

export function expiredAt(
  play: { plannedEnd?: Date | null; overtime?: boolean },
  now: Date,
) {
  return !play.overtime && play.plannedEnd && play.plannedEnd <= now
    ? play.plannedEnd
    : null
}
export function endAfter(from: Date, minutes: number) {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
    throw new RangeError('Invalid duration')
  return new Date(from.getTime() + minutes * 60000)
}

export function startPricing(
  raw: unknown,
  hourly: number,
  now: Date,
  minutes?: number,
  packageName?: string,
) {
  const rules = pricingRules.parse(raw)
  const selected = packageName
    ? rules.packages.find((p) => p.name === packageName)
    : null
  if (packageName && !selected) throw new RangeError('Package unavailable')
  const local = new Date(now.getTime() + 8 * 3600000)
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes()
  const happy = rules.happyHour
  const happyHour =
    !!happy &&
    happy.days.includes(local.getUTCDay()) &&
    minute >= happy.startMinute &&
    minute < happy.endMinute
  const rate = happyHour ? happy!.hourly : hourly
  const duration = selected?.minutes ?? minutes
  const plannedEnd = duration ? endAfter(now, duration) : null
  const pricing = pricingSnapshot.parse({
    ...{
      rounding: rules.rounding,
      minimum: rules.minimum,
      graceMinutes: rules.graceMinutes,
    },
    overtimeHourly: rules.overtimeHourly,
    package: selected ?? null,
    includedEnd: plannedEnd?.toISOString() ?? null,
    happyHour,
  })
  return { hourly: rate, plannedEnd, pricing, overtime: rules.overtime }
}

type SessionClock = Pick<
  Timeline,
  'startedAt' | 'stoppedAt' | 'plannedEnd' | 'overtime' | 'pauses'
>

export function activeDuration(play: SessionClock, now: Date) {
  const end = play.stoppedAt ?? expiredAt(play, now) ?? now
  return activeBetween(play, play.startedAt.getTime(), end.getTime())
}

function activeBetween(play: SessionClock, from: number, end: number) {
  let cursor = play.startedAt.getTime()
  let activeMs = 0
  for (const pause of play.pauses) {
    const start = pause.startedAt.getTime()
    const resume = (pause.endedAt ?? new Date(end)).getTime()
    if (start < cursor || resume < start || resume > end)
      throw new RangeError('Invalid pause interval')
    activeMs += Math.max(0, Math.min(start, end) - Math.max(cursor, from))
    cursor = resume
  }
  if (end < cursor) throw new RangeError('Invalid clock')
  return activeMs + Math.max(0, end - Math.max(cursor, from))
}

function units(ms: number, rounding: PricingSnapshot['rounding']) {
  const unit =
    rounding === 'HOUR' ? 3600000 : rounding === 'MINUTE' ? 60000 : 1000
  return rounding === 'SECOND' ? Math.floor(ms / unit) : Math.ceil(ms / unit)
}
function numerator(
  hourly: number,
  ms: number,
  rounding: PricingSnapshot['rounding'],
) {
  const seconds = rounding === 'HOUR' ? 3600 : rounding === 'MINUTE' ? 60 : 1
  return BigInt(hourly) * BigInt(units(ms, rounding)) * BigInt(seconds)
}

export function breakdown(play: Timeline, now: Date) {
  const start = play.startedAt.getTime()
  const end = (play.stoppedAt ?? expiredAt(play, now) ?? now).getTime()
  const pricing = pricingSnapshot.parse(play.pricing ?? {})
  const activeMs = activeDuration(play, now)
  validateTimeAndRate(play.hourly, activeMs)
  const boundary = pricing.includedEnd ? Date.parse(pricing.includedEnd) : end
  const grace = pricing.graceMinutes * 60000
  // Subtract the overtime grace window before counting chargeable active time.
  const overtimeMs = activeBetween(play, Math.max(start, boundary + grace), end)
  const beforeOvertime = activeBetween(play, Math.max(start, boundary), end)
  const regularMs = Math.max(
    0,
    activeMs - beforeOvertime - (pricing.package ? 0 : grace),
  )
  const base = pricing.package
    ? BigInt(pricing.package.price) * 3600n
    : numerator(play.hourly, regularMs, pricing.rounding)
  const extra = numerator(
    pricing.overtimeHourly || play.hourly,
    overtimeMs,
    pricing.rounding,
  )
  const gross = Number((base + extra + 1800n) / 3600n)
  const subtotal = Math.max(pricing.minimum, gross)
  if (!Number.isSafeInteger(subtotal)) throw new RangeError('Fee too large')
  const fee = memberFee(subtotal, play.discountPercent)
  return { activeMs, fee, subtotal, discount: subtotal - fee, overtimeMs }
}

export function quote(play: Timeline, now: Date) {
  const { activeMs, fee } = breakdown(play, now)
  return { activeMs, fee }
}

function validateTimeAndRate(hourly: number, activeMs: number) {
  if (
    !Number.isSafeInteger(hourly) ||
    hourly <= 0 ||
    !Number.isSafeInteger(activeMs) ||
    activeMs < 0
  )
    throw new RangeError('Invalid time or rate')
}

export function feeAt(hourly: number, activeMs: number) {
  validateTimeAndRate(hourly, activeMs)
  const seconds = BigInt(Math.floor(activeMs / 1000))
  const fee = (BigInt(hourly) * seconds + 1800n) / 3600n
  if (fee > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('Fee too large')
  return Number(fee)
}
// Calculate the discount once on the prorated table charge, rounding half up.
export function memberFee(gross: number, percent = 0) {
  if (
    !Number.isSafeInteger(gross) ||
    gross < 0 ||
    !Number.isInteger(percent) ||
    percent < 0 ||
    percent > 100
  )
    throw new RangeError('Invalid fee or discount')
  return gross - Number((BigInt(gross) * BigInt(percent) + 50n) / 100n)
}
export * from './checkout'
