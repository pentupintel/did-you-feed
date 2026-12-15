import { animalSkipsFeeding } from './animalFeeding'
import { isWaterFinishedLine } from './water'
import { animalLabel, animalType, type AnimalFeeding, type BarnEvent, type Completion, type Horse, type Snapshot, type Task } from './types'
import { addDays, atTime, calendarDay, compareTimes, diffDays, formatTime, localDate, pad, weekday } from './dates'

export interface MedMark {
  day: number
  total: number
}

export type ItemWhen = 'today' | 'overdue' | 'within24h' | 'pinned'

export interface OpenItem {
  task: Task
  date: string
  at: Date
  openHorseIds: string[]
  when: ItemWhen
  med: MedMark | null
}

export interface TodayLists {
  appointments: BarnEvent[]
  overdueEvents: BarnEvent[]
  overdue: OpenItem[]
  feeding: OpenItem[]
  care: OpenItem[]
  other: OpenItem[]
  extras: OpenItem[]
}

export function activeHorses(horses: Horse[]): Horse[] {
  return horses.filter((h) => !h.deletedAt && !h.archived)
}

export function occursOn(task: Task, date: string): boolean {
  if (task.deletedAt) return false
  if (task.skipDates?.includes(date)) return false
  if (date < task.startDate) return false
  if (task.endDate && date > task.endDate) return false
  if (task.repeat.type === 'dates') return task.repeat.dates.includes(date)
  if (task.kind === 'med') {
    if (!task.medDays || task.medDays < 1) return false
    return date <= addDays(task.startDate, task.medDays - 1)
  }
  if (task.spanDays && task.spanDays > 0) {
    return date <= addDays(task.startDate, task.spanDays - 1)
  }
  if (task.repeat.type === 'once') return date === task.startDate
  if (task.repeat.type === 'daily') return true
  return task.repeat.days.includes(weekday(date))
}

export function medMark(task: Task, date: string): MedMark | null {
  if (task.kind !== 'med' || !task.medDays) return null
  const day = diffDays(date, task.startDate) + 1
  if (day < 1 || day > task.medDays) return null
  return { day, total: task.medDays }
}

export function isMedExpired(task: Task, today: string): boolean {
  if (task.kind !== 'med' || !task.medDays) return false
  return today > addDays(task.startDate, task.medDays - 1)
}

/** Whole-barn chores skip an animal on days before it was added. */
export function animalOnRoster(animal: Horse, date: string, timeZone = 'America/New_York'): boolean {
  if (!animal.createdAt) return true
  const joined = calendarDay(new Date(animal.createdAt), timeZone)
  return joined <= date
}

export function assignedHorseIds(
  task: Task,
  horses: Horse[],
  feedings: AnimalFeeding[] = [],
  onDate?: string,
  timeZone = 'America/New_York',
): { ids: string[]; barnWide: boolean } {
  const active = activeHorses(horses)
    .filter((animal) => !onDate || animalOnRoster(animal, onDate, timeZone))
    .filter((animal) => !animalSkipsFeeding(animal, task.id, feedings))
  if (task.horseIds.length === 0) {
    return { ids: active.map((h) => h.id), barnWide: true }
  }
  return {
    ids: active.filter((h) => task.horseIds.includes(h.id)).map((h) => h.id),
    barnWide: false,
  }
}

export function openHorseIds(
  task: Task,
  horses: Horse[],
  completions: Completion[],
  date: string,
  feedings: AnimalFeeding[] = [],
): string[] {
  const { ids, barnWide } = assignedHorseIds(task, horses, feedings, date)
  const relevant = completions.filter(
    (c) => !c.deletedAt && c.taskId === task.id && c.date === date,
  )
  if (ids.length === 0) {
    if (!barnWide) return []
    return relevant.length > 0 ? [] : ['*']
  }
  const covered = new Set<string>()
  for (const c of relevant) {
    if (c.horseIds.length === 0) {
      for (const id of ids) covered.add(id)
    } else {
      for (const id of c.horseIds) covered.add(id)
    }
  }
  return ids.filter((id) => !covered.has(id))
}

/** How many of the animals due that day are already checked off. */
export function choreProgress(
  task: Task,
  horses: Horse[],
  completions: Completion[],
  date: string,
  feedings: AnimalFeeding[] = [],
): { done: number; total: number } {
  const { ids } = assignedHorseIds(task, horses, feedings)
  const open = openHorseIds(task, horses, completions, date, feedings)
  if (ids.length === 0) return { done: open.length === 0 ? 1 : 0, total: 1 }
  const still = open.includes('*') ? ids.length : open.filter((id) => ids.includes(id)).length
  return { done: Math.max(0, ids.length - still), total: ids.length }
}

/** "3 of 5 fed" while a feeding is still open. A finished feeding has no label. */
export function partialFedLabel(progress: { done: number; total: number }, kind: string): string | null {
  if (kind !== 'feeding') return null
  if (progress.done <= 0 || progress.done >= progress.total) return null
  return `${progress.done} of ${progress.total} fed`
}

/**
 * One row per chore that is fully done today.
 * A partial check-off stays on Due. A check-off from another day does not appear here,
 * even if it was saved after midnight.
 */
export function finishedTodayCompletions(input: {
  completions: Completion[]
  tasks: Task[]
  horses: Horse[]
  feedings?: AnimalFeeding[]
  today: string
}): Completion[] {
  const feedings = input.feedings ?? []
  const groups = new Map<string, Completion[]>()
  for (const row of input.completions) {
    if (row.deletedAt || row.date !== input.today) continue
    if (isWaterFinishedLine(row.note)) continue
    const list = groups.get(row.taskId) ?? []
    list.push(row)
    groups.set(row.taskId, list)
  }
  const out: Completion[] = []
  for (const [taskId, list] of groups) {
    const task = input.tasks.find((item) => item.id === taskId && !item.deletedAt)
    if (task && openHorseIds(task, input.horses, input.completions, input.today, feedings).length > 0) continue
    const newest = [...list].sort((a, b) => doneStamp(b).localeCompare(doneStamp(a)))[0]
    if (newest) out.push(newest)
  }
  return out.sort((a, b) => doneStamp(b).localeCompare(doneStamp(a)))
}

function doneStamp(row: { createdAt: string; updatedAt?: string | null }): string {
  if (row.updatedAt && row.updatedAt > row.createdAt) return row.updatedAt
  return row.createdAt
}

const HOUR = 60 * 60 * 1000

function groupOf(task: Task): 'feeding' | 'care' | 'other' | 'extras' {
  if (task.kind === 'feeding') return 'feeding'
  if (task.kind === 'care' || task.kind === 'med') return 'care'
  if (task.kind === 'extra' || task.alerts === false) return 'extras'
  return 'other'
}

function nextDate(task: Task, from: string): string | null {
  for (let i = 0; i < 62; i++) {
    const d = addDays(from, i)
    if (occursOn(task, d)) return d
  }
  return null
}

function firstOccurrence(task: Task): string | null {
  return nextDate(task, task.startDate)
}

/**
 * Daily chores stay on their own day. A future date lands on Today only when it is
 * a one-off, or the first day of a repeating chore, and it is due within 24 hours.
 */
export function showsEarlyOnToday(task: Task, date: string, today: string, at: Date, now: Date): boolean {
  if (task.deletedAt || task.alerts === false) return false
  if (date <= today) return false
  const delta = at.getTime() - now.getTime()
  if (delta <= 0 || delta > 24 * HOUR) return false
  if (task.repeat.type === 'weekdays') return false
  if (task.repeat.type === 'once' || task.repeat.type === 'dates') return true
  return firstOccurrence(task) === date
}

export function isLate(completion: Completion, task: Task): boolean {
  if (!task.time) return false
  const due = atTime(completion.date, task.time).getTime()
  return new Date(completion.createdAt).getTime() > due + 30 * 60 * 1000
}

export function buildToday(snap: Snapshot, now: Date): TodayLists {
  const today = localDate(now)
  const horizon = now.getTime() + 24 * HOUR
  const overdueStart = addDays(today, -60)
  const seen = new Set<string>()

  const lists: TodayLists = {
    appointments: [],
    overdueEvents: [],
    overdue: [],
    feeding: [],
    care: [],
    other: [],
    extras: [],
  }

  const add = (task: Task, date: string, when: ItemWhen) => {
    const key = `${task.id}:${date}`
    if (seen.has(key)) return
    if (!occursOn(task, date)) return
    const open = openHorseIds(task, snap.horses, snap.completions, date, snap.animalFeedings ?? [])
    if (open.length === 0) return
    seen.add(key)
    const item: OpenItem = {
      task,
      date,
      at: atTime(date, task.time),
      openHorseIds: open,
      when,
      med: medMark(task, date),
    }
    if (when === 'overdue') lists.overdue.push(item)
    else lists[groupOf(task)].push(item)
  }

  for (const task of snap.tasks) {
    if (task.deletedAt) continue
    const quiet = task.alerts === false
    const from = task.startDate > overdueStart ? task.startDate : overdueStart

    if (!quiet) {
      let cursor = from
      while (cursor < today) {
        if (occursOn(task, cursor)) add(task, cursor, 'overdue')
        cursor = addDays(cursor, 1)
      }
    }

    for (let step = 0; step <= 2; step++) {
      const date = addDays(today, step)
      if (!occursOn(task, date)) continue
      const at = atTime(date, task.time)
      if (date === today) add(task, date, 'today')
      else if (showsEarlyOnToday(task, date, today, at, now)) add(task, date, 'within24h')
    }

    if (!quiet && task.pinToTodayOn === today) {
      const next = nextDate(task, today)
      if (next) add(task, next, 'pinned')
    }
  }

  for (const event of snap.events) {
    if (event.deletedAt || event.attended) continue
    const at = atTime(event.date, event.time)
    if (event.date < today) lists.overdueEvents.push(event)
    else if (event.date === today || (at.getTime() > now.getTime() && at.getTime() <= horizon) || event.pinToTodayOn === today) {
      lists.appointments.push(event)
    }
  }
  const byTime = (a: OpenItem, b: OpenItem) => a.at.getTime() - b.at.getTime()
  lists.appointments.sort((a, b) => atTime(a.date, a.time).getTime() - atTime(b.date, b.time).getTime())
  lists.overdueEvents.sort((a, b) => atTime(a.date, a.time).getTime() - atTime(b.date, b.time).getTime())
  lists.overdue.sort(byTime)
  lists.feeding.sort(byTime)
  lists.care.sort(byTime)
  lists.other.sort(byTime)
  lists.extras.sort(byTime)
  return lists
}

export type Dot = 'green' | 'red'

/** Past days only. Green means every required chore was done on time. Red means a miss or a late check. */
export function dotsForDate(snap: Snapshot, date: string, today: string): Dot[] {
  if (date >= today) return []
  const tasks = snap.tasks.filter(
    (t) => !t.deletedAt && t.alerts !== false && occursOn(t, date),
  )
  if (tasks.length === 0) return []
  for (const task of tasks) {
    if (openHorseIds(task, snap.horses, snap.completions, date, snap.animalFeedings ?? []).length > 0) return ['red']
    const late = snap.completions.some(
      (c) => !c.deletedAt && c.taskId === task.id && c.date === date && isLate(c, task),
    )
    if (late) return ['red']
  }
  return ['green']
}

export function eventsOnDate(snap: Snapshot, date: string): BarnEvent[] {
  return snap.events
    .filter((event) => !event.deletedAt && event.date === date)
    .sort((a, b) => compareTimes(a.time, b.time) || a.title.localeCompare(b.title))
}

export function choresOnDate(snap: Snapshot, date: string): Task[] {
  return snap.tasks
    .filter((task) => !task.deletedAt && occursOn(task, date))
    .sort((a, b) => compareTimes(a.time, b.time) || a.title.localeCompare(b.title))
}

/** Every chore that falls on this date, including picked days, every day, and weekdays. */
export function calendarChores(snap: Snapshot, date: string): Task[] {
  return choresOnDate(snap, date)
}

/** Chores named for this animal. A whole-barn chore is not on one animal's list. */
export function choresForAnimal<T extends { deletedAt: string | null; horseIds: string[] }>(tasks: T[], animalId: string): T[] {
  return tasks.filter((task) => !task.deletedAt && task.horseIds.includes(animalId))
}

export interface UpcomingRow {
  at: Date
  date: string
  task: OpenItem | null
  event: BarnEvent | null
}

/** The next dated item for each chore or visit that is still more than 24 hours away. */
export function buildUpcoming(snap: Snapshot, now: Date): UpcomingRow[] {
  const today = localDate(now)
  const horizon = now.getTime() + 24 * HOUR
  const rows: UpcomingRow[] = []

  for (const task of snap.tasks) {
    if (task.deletedAt) continue
    const pinnedDate = task.pinToTodayOn === today ? nextDate(task, today) : null
    for (let step = 0; step <= 60; step++) {
      const date = addDays(today, step)
      if (!occursOn(task, date)) continue
      const open = openHorseIds(task, snap.horses, snap.completions, date, snap.animalFeedings ?? [])
      if (open.length === 0) continue
      const at = atTime(date, task.time)
      const onToday = date === today || date === pinnedDate || showsEarlyOnToday(task, date, today, at, now)
      if (onToday) continue
      if (date < today) continue
      rows.push({
        at,
        date,
        event: null,
        task: {
          task,
          date,
          at,
          openHorseIds: open,
          when: 'today',
          med: medMark(task, date),
        },
      })
      break
    }
  }

  for (const event of snap.events) {
    if (event.deletedAt || event.attended) continue
    const at = atTime(event.date, event.time)
    const onToday =
      event.date === today ||
      event.pinToTodayOn === today ||
      (event.date < today) ||
      (at.getTime() > now.getTime() && at.getTime() <= horizon)
    if (onToday) continue
    rows.push({ at, date: event.date, task: null, event })
  }

  rows.sort((a, b) => a.at.getTime() - b.at.getTime())
  return rows
}

export interface Placement {
  occursToday: boolean
  autoOnToday: boolean
  next: { date: string; at: Date } | null
}

/** Where a task would land if saved right now. Drives the 24-hour checkboxes. */
export function placement(task: Task, now: Date): Placement {
  const today = localDate(now)
  const occursToday = occursOn(task, today)
  let next: { date: string; at: Date } | null = null
  for (let i = 0; i < 62; i++) {
    const date = addDays(today, i)
    if (!occursOn(task, date)) continue
    const at = atTime(date, task.time)
    if (at.getTime() >= now.getTime()) {
      next = { date, at }
      break
    }
  }
  const early =
    next != null && showsEarlyOnToday(task, next.date, today, next.at, now)
  return {
    occursToday,
    autoOnToday: task.alerts === false ? occursToday : occursToday || early,
    next,
  }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** A one-off, or the first day of a repeating chore, can land on Today a day early. Weekday chores cannot. */
function showsADayEarly(task: Task, date: string): boolean {
  if (task.deletedAt || task.alerts === false) return false
  if (task.repeat.type === 'weekdays') return false
  if (task.repeat.type === 'once' || task.repeat.type === 'dates') return true
  return firstOccurrence(task) === date
}

function clockPhrase(at: Date, now: Date): string {
  const day = localDate(at)
  const today = localDate(now)
  const clock = formatTime(`${pad(at.getHours())}:${pad(at.getMinutes())}`)
  if (day === today) return at.getHours() >= 12 ? `at ${clock} tonight` : `at ${clock}`
  if (day === addDays(today, 1)) return `tomorrow at ${clock}`
  return `${WEEKDAYS[weekday(day)]} at ${clock}`
}

/** The sentence after Save task. It uses the same Today rule as the list. */
export function savedTaskMessage(task: Task, now: Date): string {
  const today = localDate(now)
  const place = placement(task, now)
  const onToday = task.pinToTodayOn === today || place.autoOnToday
  let text = "Saved. It's on Today."
  if (!onToday) {
    const next = place.next
    if (!next) text = 'Saved.'
    else {
      const show = showsADayEarly(task, next.date) ? new Date(next.at.getTime() - 24 * HOUR) : atTime(next.date, '00:00')
      text = `Saved. It shows on Today ${clockPhrase(show, now)}.`
    }
  }
  if (task.showOnCalendar) text += ' Also on Calendar.'
  return text
}

export function barnPhrase(horses: Horse[]): string {
  const active = activeHorses(horses)
  if (active.some((animal) => animalType(animal) !== 'horse')) return 'Whole barn'
  return 'All horses'
}

function animalName(animal: Horse): string {
  if (animalType(animal) === 'horse') return animal.name
  return `${animal.name} · ${animalLabel(animal)}`
}

export function horsePhrase(
  ids: string[],
  horses: Horse[],
  barnWide: boolean,
): string {
  const everyone = barnPhrase(horses)
  if (ids.includes('*')) return everyone
  const active = activeHorses(horses)
  const named = ids
    .map((id) => active.find((animal) => animal.id === id))
    .filter((animal): animal is Horse => Boolean(animal))
  if (named.length === 0) return barnWide ? everyone : 'No animal'
  if (barnWide && named.length === active.length) {
    return named.length === 1 ? animalName(named[0]!) : everyone
  }
  const names = named.map(animalName)
  if (names.length <= 3) return names.join(', ')
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`
}

export function itemFor(
  task: Task,
  date: string,
  horses: Horse[],
  completions: Completion[],
  feedings: AnimalFeeding[] = [],
): OpenItem | null {
  if (!occursOn(task, date)) return null
  const open = openHorseIds(task, horses, completions, date, feedings)
  if (open.length === 0) return null
  return {
    task,
    date,
    at: atTime(date, task.time),
    openHorseIds: open,
    when: 'today',
    med: medMark(task, date),
  }
}

export function countOpen(lists: TodayLists): number {
  return (
    lists.appointments.length +
    lists.overdueEvents.length +
    lists.overdue.length +
    lists.feeding.length +
    lists.care.length +
    lists.other.length +
    lists.extras.length
  )
}
