import { addDays } from './dates'

export const APPOINTMENT_THREE_DAY_MS = 72 * 60 * 60 * 1000
export const APPOINTMENT_ONE_DAY_MS = 24 * 60 * 60 * 1000
/** A reminder whose send time is already this far past is skipped. */
export const APPOINTMENT_LATE_MS = 2 * 60 * 60 * 1000
export const ALL_DAY_REMIND_AT = '09:00'
const APPOINTMENT_TAP_KEY = 'dyf-appointment-open'
const APPOINTMENT_TAP_HOLD_MS = 60_000

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export type AppointmentReminderKind = '3day' | '24hour'

export interface AppointmentForReminder {
  id: string
  name: string
  date: string
  /** Null is an all-day appointment. */
  time: string | null
  animals: string[]
  deletedAt?: string | null
  /** Missing means remind everyone. */
  remind?: boolean | null
}

export interface AppointmentReminderMark {
  eventId: string
  kind: AppointmentReminderKind
  eventDate: string
  eventTime: string
}

export interface PlannedAppointmentReminder {
  eventId: string
  kind: AppointmentReminderKind
  eventDate: string
  eventTime: string
  sendAt: string
  body: string
  url: string
  markId: string
}

/** Wall-clock time in an IANA zone, as a real instant. */
export function barnInstant(date: string, hhmm: string, timeZone: string): Date {
  const [hour, minute] = hhmm.split(':').map(Number)
  const [year, month, day] = date.split('-').map(Number)
  let utc = Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1, hour || 0, minute || 0, 0)
  for (let pass = 0; pass < 3; pass++) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || 'America/New_York',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(new Date(utc))
    const value = (type: string) => Number(parts.find((part) => part.type === type)?.value)
    let gotHour = value('hour')
    if (gotHour === 24) gotHour = 0
    const got = Date.UTC(value('year'), value('month') - 1, value('day'), gotHour, value('minute'), value('second'))
    const wanted = Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1, hour || 0, minute || 0, 0)
    const delta = wanted - got
    if (delta === 0) break
    utc += delta
  }
  return new Date(utc)
}

export function appointmentDayLabel(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  const stamp = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1, 12))
  return `${WEEKDAYS[stamp.getUTCDay()]}, ${MONTHS[(month ?? 1) - 1]} ${day}`
}

export function appointmentTimeLabel(hhmm: string): string {
  const [hRaw, mRaw] = hhmm.split(':').map(Number)
  const hour = hRaw ?? 0
  const minute = mRaw ?? 0
  const suffix = hour >= 12 ? 'PM' : 'AM'
  const hr = hour % 12 || 12
  const mm = String(minute).padStart(2, '0')
  return `${hr}:${mm} ${suffix}`
}

export function appointmentReminderBody(input: {
  kind: AppointmentReminderKind
  name: string
  animals: string[]
  dayLabel: string
  timeLabel: string | null
}): string {
  const name = input.name.trim() || 'Appointment'
  const animals = input.animals.map((animal) => animal.trim()).filter(Boolean)
  const who = animals.length > 0 ? ` for ${animals.join(', ')}` : ''
  const clock = input.timeLabel ? ` at ${input.timeLabel}` : ''
  if (input.kind === '3day') return `Reminder: ${name}${who} is in 3 days, ${input.dayLabel}${clock}.`
  return `Tomorrow: ${name}${who}${clock}.`
}

export function appointmentOpenUrl(date: string): string {
  return `/?reminder=1#/calendar/${date}`
}

export function planAppointmentReminders(input: {
  now: Date
  timeZone: string
  events: AppointmentForReminder[]
  sent: AppointmentReminderMark[]
}): PlannedAppointmentReminder[] {
  const zone = input.timeZone.trim() || 'America/New_York'
  const planned: PlannedAppointmentReminder[] = []
  for (const event of input.events) {
    if (event.deletedAt || event.remind === false) continue
    if (!/^\d{4}-\d{2}-\d{2}$/.test(event.date)) continue
    const timed = Boolean(event.time && /^\d{1,2}:\d{2}/.test(event.time))
    const start = timed ? barnInstant(event.date, normalizeHm(event.time!), zone) : null
    const slots: Array<{ kind: AppointmentReminderKind; sendAt: Date }> = timed
      ? [
          { kind: '3day', sendAt: new Date(start!.getTime() - APPOINTMENT_THREE_DAY_MS) },
          { kind: '24hour', sendAt: new Date(start!.getTime() - APPOINTMENT_ONE_DAY_MS) },
        ]
      : [
          { kind: '3day', sendAt: barnInstant(addDays(event.date, -3), ALL_DAY_REMIND_AT, zone) },
          { kind: '24hour', sendAt: barnInstant(addDays(event.date, -1), ALL_DAY_REMIND_AT, zone) },
        ]
    const timeKey = timed ? normalizeHm(event.time!) : ''
    const timeLabel = timed ? appointmentTimeLabel(timeKey) : null
    for (const slot of slots) {
      const late = input.now.getTime() - slot.sendAt.getTime()
      if (late < 0 || late > APPOINTMENT_LATE_MS) continue
      const sent = input.sent.some(
        (mark) =>
          mark.eventId === event.id &&
          mark.kind === slot.kind &&
          mark.eventDate === event.date &&
          (mark.eventTime || '') === timeKey,
      )
      if (sent) continue
      planned.push({
        eventId: event.id,
        kind: slot.kind,
        eventDate: event.date,
        eventTime: timeKey,
        sendAt: slot.sendAt.toISOString(),
        body: appointmentReminderBody({
          kind: slot.kind,
          name: event.name,
          animals: event.animals,
          dayLabel: appointmentDayLabel(event.date),
          timeLabel,
        }),
        url: appointmentOpenUrl(event.date),
        markId: `event:${event.id}:${slot.kind}:${event.date}:${timeKey}`,
      })
    }
  }
  return planned
}

/** A notification tap keeps that calendar day through the reopen-to-Today check for one minute. */
export function rememberAppointmentTap(search: string, hash: string, storage: Storage | null = appointmentStorage()): void {
  if (!storage) return
  if (!/^#\/calendar\/\d{4}-\d{2}-\d{2}$/.test(hash)) return
  const params = new URLSearchParams(search.replace(/^\?/, ''))
  if (params.get('reminder') !== '1') return
  try {
    storage.setItem(APPOINTMENT_TAP_KEY, String(Date.now()))
  } catch {
    /* private mode */
  }
}

export function appointmentTapHeld(now = Date.now(), storage: Storage | null = appointmentStorage()): boolean {
  if (!storage) return false
  try {
    const at = Number(storage.getItem(APPOINTMENT_TAP_KEY))
    return Number.isFinite(at) && now - at < APPOINTMENT_TAP_HOLD_MS && now - at >= 0
  } catch {
    return false
  }
}

function appointmentStorage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

function normalizeHm(hhmm: string): string {
  const [h, m] = hhmm.split(':')
  return `${String(Number(h)).padStart(2, '0')}:${String(Number(m ?? 0)).padStart(2, '0')}`
}
