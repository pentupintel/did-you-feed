import { addDays, atTime, formatTime, parseDate } from './dates'
import type { BarnEvent } from './types'
import type { OpenItem, TodayLists } from './schedule'

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'] as const
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

export type MissedRow = { kind: 'task'; item: OpenItem } | { kind: 'event'; event: BarnEvent }
export type UpcomingRow = { kind: 'task'; item: OpenItem } | { kind: 'event'; event: BarnEvent }

export interface TodayBoard {
  missed: MissedRow[]
  due: OpenItem[]
  upcoming: UpcomingRow[]
}

function groupRank(item: OpenItem): number {
  if (item.task.kind === 'feeding') return 0
  if (item.task.kind === 'care' || item.task.kind === 'med') return 1
  if (item.task.kind === 'extra' || item.task.alerts === false) return 3
  return 2
}

/** Missed days, chores due today, and the existing early/pinned/event rows. */
export function arrangeToday(lists: TodayLists): TodayBoard {
  const due: OpenItem[] = []
  const upcomingTasks: OpenItem[] = []
  for (const item of [...lists.feeding, ...lists.care, ...lists.other, ...lists.extras]) {
    if (item.when === 'today') due.push(item)
    else upcomingTasks.push(item)
  }
  due.sort((a, b) => a.at.getTime() - b.at.getTime() || groupRank(a) - groupRank(b))
  const missed: MissedRow[] = [
    ...lists.overdue.map((item) => ({ kind: 'task' as const, item })),
    ...lists.overdueEvents.map((event) => ({ kind: 'event' as const, event })),
  ]
  missed.sort((a, b) => missedAt(a) - missedAt(b))
  const upcoming: UpcomingRow[] = [
    ...upcomingTasks.map((item) => ({ kind: 'task' as const, item })),
    ...lists.appointments.map((event) => ({ kind: 'event' as const, event })),
  ]
  upcoming.sort((a, b) => upcomingAt(a) - upcomingAt(b))
  return { missed, due, upcoming }
}

function missedAt(row: MissedRow): number {
  return row.kind === 'task' ? row.item.at.getTime() : atTime(row.event.date, row.event.time).getTime()
}

function upcomingAt(row: UpcomingRow): number {
  return row.kind === 'task' ? row.item.at.getTime() : atTime(row.event.date, row.event.time).getTime()
}

export function missedDateLabel(date: string): string {
  const day = parseDate(date)
  return `MISSED · ${WEEKDAYS[day.getDay()]}, ${MONTHS[day.getMonth()]} ${day.getDate()}`
}

export function missedTitle(title: string, date: string, today: string): string {
  if (date === addDays(today, -1)) return `Last night's ${title}`
  return title
}

export function missedActionLabel(_kind: string): string {
  return 'Record as done'
}

/** Due items whose time has passed, then the ones still ahead today. */
export function splitDue(items: OpenItem[], now: Date): { now: OpenItem[]; later: OpenItem[] } {
  const dueNow: OpenItem[] = []
  const later: OpenItem[] = []
  for (const item of items) {
    if (!item.task.time || item.at.getTime() <= now.getTime()) dueNow.push(item)
    else later.push(item)
  }
  return { now: dueNow, later }
}

export function upcomingWhen(date: string, time: string | null): string {
  return `${WEEKDAY_SHORT[parseDate(date).getDay()]} ${formatTime(time)}`
}

/** The first card says Next up until its time has passed. After that it says Overdue. */
export function dueKicker(item: OpenItem, items: OpenItem[], now: Date): 'Overdue' | 'Next up' | null {
  if (item.at.getTime() < now.getTime()) return 'Overdue'
  const upcoming = items.find((row) => row.at.getTime() >= now.getTime())
  if (upcoming && upcoming.task.id === item.task.id && upcoming.date === item.date) return 'Next up'
  return null
}

export function dueProgress(left: number, done: number): number {
  const total = left + done
  if (total <= 0) return 1
  return done / total
}
