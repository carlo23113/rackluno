export function validDuration(minutes: number) {
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440
}
export function conflictsWithBooking(
  from: number,
  minutes: number,
  next?: string,
) {
  return !!next && (!minutes || from + minutes * 60000 > Date.parse(next))
}
export function playTime(ms: number) {
  return new Date(ms).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  })
}
