export function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** The phone's zone. Barn due times use this when the barn has not stored one yet. */
export function browserTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (zone) return zone
  } catch {
    // A locked-down browser still gets the barn default.
  }
  return 'America/New_York'
}

export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Calendar day in a named zone. The phone uses its own zone, which is not UTC. */
export function calendarDay(d: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d)
  const year = parts.find((part) => part.type === 'year')?.value
  const month = parts.find((part) => part.type === 'month')?.value
  const day = parts.find((part) => part.type === 'day')?.value
  return `${year}-${month}-${day}`
}

/** A Date whose local fields match the wall clock in that zone, so Today follows the phone. */
export function wallClock(d: Date, timeZone: string): Date {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(d)
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  return new Date(value('year'), value('month') - 1, value('day'), value('hour'), value('minute'), value('second'))
}

export function parseDate(iso: string): Date {
  const [y, m, day] = iso.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, day ?? 1)
}

export function addDays(iso: string, days: number): string {
  const d = parseDate(iso)
  d.setDate(d.getDate() + days)
  return localDate(d)
}

export function diffDays(later: string, earlier: string): number {
  const ms = parseDate(later).getTime() - parseDate(earlier).getTime()
  return Math.round(ms / 86_400_000)
}

export function weekday(iso: string): number {
  return parseDate(iso).getDay()
}

/** Minutes since midnight. Null and unreadable times sort after every real time. Accepts 9:00, 09:00, and 7:00 PM. */
export function minutesOfDay(hhmm: string | null | undefined): number {
  if (!hhmm) return 24 * 60 + 1
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})(?:\s*([AaPp])\.?M\.?)?/)
  if (!match) return 24 * 60 + 1
  let hour = Number(match[1])
  const minute = Number(match[2])
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return 24 * 60 + 1
  const suffix = match[3]?.toUpperCase()
  if (suffix === 'P' && hour < 12) hour += 12
  if (suffix === 'A' && hour === 12) hour = 0
  return hour * 60 + minute
}

export function compareTimes(a: string | null | undefined, b: string | null | undefined): number {
  return minutesOfDay(a) - minutesOfDay(b)
}

export function atTime(iso: string, hhmm: string | null): Date {
  const d = parseDate(iso)
  if (!hhmm) {
    d.setHours(21, 0, 0, 0)
    return d
  }
  const minutes = minutesOfDay(hhmm)
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0)
  return d
}

export function formatTime(hhmm: string | null): string {
  if (!hhmm) return 'Anytime'
  const [hRaw, mRaw] = hhmm.split(':').map(Number)
  const h = hRaw ?? 0
  const m = mRaw ?? 0
  const suffix = h >= 12 ? 'PM' : 'AM'
  const hr = h % 12 || 12
  return `${hr}:${pad(m)} ${suffix}`
}

export function formatLong(iso: string): string {
  return parseDate(iso).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
}

export function formatShort(iso: string): string {
  return parseDate(iso).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

export function formatMonth(year: number, month: number): string {
  return new Date(year, month, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  })
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const WEEKDAY_UPPER = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const

export const WEEKDAY_LABELS = WEEKDAY_SHORT

/** Thu, Dec 10. English, so the calendar matches the preview on every phone. */
export function formatCompactDate(iso: string): string {
  const day = parseDate(iso)
  return `${WEEKDAY_SHORT[day.getDay()]}, ${MONTH_SHORT[day.getMonth()]} ${day.getDate()}`
}

/** FRI, DEC 11. */
export function formatAppointmentHeading(iso: string): string {
  const day = parseDate(iso)
  return `${WEEKDAY_UPPER[day.getDay()]}, ${MONTH_SHORT[day.getMonth()]!.toUpperCase()} ${day.getDate()}`
}

/** December 2026. */
export function formatMonthTitle(year: number, month: number): string {
  return `${MONTH_LONG[month] ?? ''} ${year}`
}

/** today, yesterday, or a short calendar day such as Wed, Dec 2. */
export function dayWord(date: string, today: string): string {
  if (date === today) return 'today'
  if (date === addDays(today, -1)) return 'yesterday'
  return formatShort(date)
}

export function relativeDay(iso: string, today: string): string {
  if (iso === today) return 'Today'
  if (iso === addDays(today, -1)) return 'Yesterday'
  if (iso === addDays(today, 1)) return 'Tomorrow'
  return formatShort(iso)
}

export function formatClock(isoStamp: string): string {
  const d = new Date(isoStamp)
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

export const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const
