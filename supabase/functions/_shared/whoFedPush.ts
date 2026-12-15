/** WHO FED?? push planning. Same occurrence rules as the Today list, in the barn's zone. */
import { feedRowSkipped } from '../../../src/domain/feedMenu.ts'
import { whoFedMessage } from '../../../src/domain/whoFedCopy.ts'

const HOUR = 60 * 60 * 1000
export const WHO_FED_FIRST_MS = HOUR
export const WHO_FED_SECOND_MS = 30 * 60 * 1000
export const WHO_FED_LOOKBACK_MS = 4 * HOUR

export interface PushRepeat {
  type: string
  days?: number[]
  dates?: string[]
}

export interface PushTask {
  id: string
  title: string
  kind: string
  time: string | null
  alerts: boolean
  deletedAt: string | null
  startDate: string
  endDate: string | null
  spanDays: number | null
  medDays: number | null
  repeat: PushRepeat
  horseIds: string[]
  skipDates?: string[]
}

export interface PushAnimal {
  id: string
  deletedAt: string | null
  archived: boolean
  /** Off unless this animal uses a different list at each barn feeding time. */
  feedByTime?: boolean
}

/** One animal's saved feeding row. A soft-deleted row does not skip them. */
export interface PushFeeding {
  horseId: string
  taskId: string
  grain: string
  deletedAt: string | null
}

export interface PushCompletion {
  taskId: string
  date: string
  horseIds: string[]
  deletedAt: string | null
}

export interface PushMark {
  taskId: string
  date: string
  alertNumber: number
  sentAt: string
}

export interface WhoFedPush {
  taskId: string
  title: string
  date: string
  due: string
  alertNumber: 1 | 2
  body: string
  noticeId: string
  markId: string
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function parseDate(iso: string): Date {
  const [y, m, day] = iso.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, day ?? 1)
}

function localDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function addDays(iso: string, days: number): string {
  const d = parseDate(iso)
  d.setDate(d.getDate() + days)
  return localDate(d)
}

export function weekday(iso: string): number {
  return parseDate(iso).getDay()
}

function minutesOfDay(hhmm: string | null | undefined): number {
  if (!hhmm) return 21 * 60
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})(?:\s*([AaPp])\.?M\.?)?/)
  if (!match) return 21 * 60
  let hour = Number(match[1])
  const minute = Number(match[2])
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return 21 * 60
  const suffix = match[3]?.toUpperCase()
  if (suffix === 'P' && hour < 12) hour += 12
  if (suffix === 'A' && hour === 12) hour = 0
  return hour * 60 + minute
}

export function formatTime(hhmm: string | null): string {
  if (!hhmm) return 'Anytime'
  const minutes = minutesOfDay(hhmm)
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  const suffix = h >= 12 ? 'PM' : 'AM'
  const hr = h % 12 || 12
  return `${hr}:${pad(m)} ${suffix}`
}

/** Wall-clock instant for a chore time in an IANA zone. */
export function zonedDue(date: string, hhmm: string | null, timeZone: string): Date {
  const minutes = minutesOfDay(hhmm)
  const hour = Math.floor(minutes / 60)
  const minute = minutes % 60
  const [y, m, d] = date.split('-').map(Number)
  let utc = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, hour, minute, 0)
  for (let pass = 0; pass < 3; pass++) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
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
    const wanted = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, hour, minute, 0)
    const delta = wanted - got
    if (delta === 0) break
    utc += delta
  }
  return new Date(utc)
}

export function zonedDay(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant)
  const year = parts.find((part) => part.type === 'year')?.value
  const month = parts.find((part) => part.type === 'month')?.value
  const day = parts.find((part) => part.type === 'day')?.value
  return `${year}-${month}-${day}`
}

/** Mirrors src/domain/schedule.ts occursOn. Extras and quiet chores are filtered by the caller. */
export function taskOccursOn(
  task: Pick<PushTask, 'deletedAt' | 'startDate' | 'endDate' | 'kind' | 'medDays' | 'spanDays' | 'repeat' | 'skipDates'>,
  date: string,
): boolean {
  if (task.deletedAt) return false
  if (task.skipDates?.includes(date)) return false
  if (date < task.startDate) return false
  if (task.endDate && date > task.endDate) return false
  if (task.repeat.type === 'dates') return (task.repeat.dates ?? []).includes(date)
  if (task.kind === 'med') {
    if (!task.medDays || task.medDays < 1) return false
    return date <= addDays(task.startDate, task.medDays - 1)
  }
  if (task.spanDays && task.spanDays > 0) {
    return date <= addDays(task.startDate, task.spanDays - 1)
  }
  if (task.repeat.type === 'once') return date === task.startDate
  if (task.repeat.type === 'daily') return true
  return (task.repeat.days ?? []).includes(weekday(date))
}

/** Same rule as the phone: a skip counts only when that animal's per-time switch is on. */
export function animalSkipsPushFeeding(animal: PushAnimal, taskId: string, feedings: PushFeeding[]): boolean {
  if (!animal.feedByTime) return false
  const row = feedings.find((item) => item.horseId === animal.id && item.taskId === taskId && !item.deletedAt)
  return row ? feedRowSkipped(row.grain) : false
}

function liveAnimals(animals: PushAnimal[]): PushAnimal[] {
  return animals.filter((animal) => !animal.deletedAt && !animal.archived)
}

/** True when Today would still list this chore for this day. */
export function choreStillOpen(
  task: PushTask,
  animals: PushAnimal[],
  completions: PushCompletion[],
  date: string,
  feedings: PushFeeding[] = [],
): boolean {
  const live = liveAnimals(animals)
  const pool = task.horseIds.length === 0 ? live : live.filter((animal) => task.horseIds.includes(animal.id))
  const assigned = pool.filter((animal) => !animalSkipsPushFeeding(animal, task.id, feedings)).map((animal) => animal.id)
  const barnWide = task.horseIds.length === 0
  if (pool.length > 0 && assigned.length === 0) return false
  const relevant = completions.filter((row) => !row.deletedAt && row.taskId === task.id && row.date === date)
  if (assigned.length === 0) {
    if (!barnWide) return false
    return relevant.length === 0
  }
  const covered = new Set<string>()
  for (const row of relevant) {
    if (row.horseIds.length === 0) {
      for (const id of assigned) covered.add(id)
    } else {
      for (const id of row.horseIds) covered.add(id)
    }
  }
  return assigned.some((id) => !covered.has(id))
}

function dayWord(date: string, today: string): string {
  if (date === today) return 'today'
  if (date === addDays(today, -1)) return 'yesterday'
  return date
}

export function whoFedBody(input: {
  title: string
  kind?: string | null
  time: string | null
  date: string
  today: string
  reminder: 1 | 2
}): string {
  const when = `${dayWord(input.date, input.today)} at ${formatTime(input.time)}`
  return whoFedMessage({ title: input.title, kind: input.kind, when, reminder: input.reminder })
}

function datesInLookback(now: Date, timeZone: string): string[] {
  const today = zonedDay(now, timeZone)
  const start = zonedDay(new Date(now.getTime() - WHO_FED_LOOKBACK_MS), timeZone)
  const dates: string[] = []
  let cursor = start
  while (cursor <= today && dates.length < 3) {
    dates.push(cursor)
    cursor = addDays(cursor, 1)
  }
  return dates
}

/**
 * First alert one hour after the due time, second 30 minutes after that, never a third.
 * The due time must fall in the last 1–4 hours and not before alerts were enabled.
 */
export function planWhoFedPushes(input: {
  now: Date
  timeZone: string
  alertsEnabledAt: Date
  tasks: PushTask[]
  animals: PushAnimal[]
  completions: PushCompletion[]
  marks: PushMark[]
  feedings?: PushFeeding[]
}): WhoFedPush[] {
  const zone = input.timeZone || 'America/New_York'
  const today = zonedDay(input.now, zone)
  const dates = datesInLookback(input.now, zone)
  const out: WhoFedPush[] = []
  for (const task of input.tasks) {
    if (task.deletedAt || task.alerts === false) continue
    for (const date of dates) {
      if (!taskOccursOn(task, date)) continue
      if (!choreStillOpen(task, input.animals, input.completions, date, input.feedings ?? [])) continue
      const due = zonedDue(date, task.time, zone)
      if (due.getTime() < input.alertsEnabledAt.getTime()) continue
      const late = input.now.getTime() - due.getTime()
      if (late < WHO_FED_FIRST_MS || late > WHO_FED_LOOKBACK_MS) continue
      const prior = input.marks.filter((mark) => mark.taskId === task.id && mark.date === date)
      if (prior.some((mark) => mark.alertNumber >= 2)) continue
      const first = prior.find((mark) => mark.alertNumber === 1)
      let alertNumber: 1 | 2 | null = null
      if (!first) alertNumber = 1
      else if (input.now.getTime() >= new Date(first.sentAt).getTime() + WHO_FED_SECOND_MS) alertNumber = 2
      if (!alertNumber) continue
      out.push({
        taskId: task.id,
        title: task.title,
        date,
        due: due.toISOString(),
        alertNumber,
        body: whoFedBody({ title: task.title, kind: task.kind, time: task.time, date, today, reminder: alertNumber }),
        noticeId: `who:${task.id}:${date}:${alertNumber}`,
        markId: `${task.id}:${date}:${alertNumber}`,
      })
    }
  }
  out.sort((a, b) => a.due.localeCompare(b.due) || a.title.localeCompare(b.title))
  return out
}

/** Later of the barn flag and the first phone that subscribed. Nothing earlier can alert. */
export function alertsCutoff(alertsEnabledAt: string | null, subscriptionCreatedAt: string[]): Date {
  const times = [alertsEnabledAt, ...subscriptionCreatedAt]
    .map((value) => (value ? new Date(value).getTime() : Number.NaN))
    .filter((value) => Number.isFinite(value))
  if (times.length === 0) return new Date()
  return new Date(Math.max(...times))
}
