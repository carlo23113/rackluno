export interface Timeline {
  startedAt: Date
  stoppedAt: Date | null
  hourly: number
  pauses: ReadonlyArray<{ startedAt: Date; endedAt: Date | null }>
}

// Accumulate milliseconds across all intervals before discarding partial seconds.
export function quote(play: Timeline, now: Date) {
  const end = (play.stoppedAt ?? now).getTime()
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
  return { activeMs, fee: feeAt(play.hourly, activeMs) }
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
export * from './checkout'
