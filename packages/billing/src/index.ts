export interface Timeline {
  plannedEnd?: Date | null
  discountPercent?: number
  startedAt: Date
  stoppedAt: Date | null
  hourly: number
  pauses: ReadonlyArray<{ startedAt: Date; endedAt: Date | null }>
}

export function expiredAt(play: { plannedEnd?: Date | null }, now: Date) {
  return play.plannedEnd && play.plannedEnd <= now ? play.plannedEnd : null
}
export function endAfter(from: Date, minutes: number) {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
    throw new RangeError('Invalid duration')
  return new Date(from.getTime() + minutes * 60000)
}

// Accumulate milliseconds across all intervals before discarding partial seconds.
export function quote(play: Timeline, now: Date) {
  const end = (play.stoppedAt ?? expiredAt(play, now) ?? now).getTime()
  let cursor = play.startedAt.getTime()
  let activeMs = 0
  for (const pause of play.pauses) {
    const start = pause.startedAt.getTime()
    const resume = (pause.endedAt ?? new Date(end)).getTime()
    if (start < cursor || resume < start || resume > end)
      throw new RangeError('Invalid pause interval')
    activeMs += start - cursor
    cursor = resume
  }
  if (end < cursor) throw new RangeError('Invalid clock')
  activeMs += end - cursor
  return {
    activeMs,
    fee: memberFee(feeAt(play.hourly, activeMs), play.discountPercent),
  }
}

export function feeAt(hourly: number, activeMs: number) {
  if (
    !Number.isSafeInteger(hourly) ||
    hourly <= 0 ||
    !Number.isSafeInteger(activeMs) ||
    activeMs < 0
  )
    throw new RangeError('Invalid time or rate')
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
