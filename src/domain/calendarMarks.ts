import { occurrenceOf } from './assign'
import { addDays, formatAppointmentHeading, formatCompactDate, formatLong, formatTime, localDate } from './dates'
import { dotsForDate, eventsOnDate, calendarChores, horsePhrase, itemFor, buildToday, type OpenItem } from './schedule'
import { arrangeToday } from './todayBoard'
import { EVENT_LABEL, type BarnEvent, type Horse, type Snapshot, type Task } from './types'

export type CalendarView = 'month' | 'week' | 'day'
export type MarkShape = 'feed' | 'task' | 'visit'
export type CareMark = 'open' | 'done' | null

/** Today and the six days after it. */
export function weekDates(today: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(today, index))
}

/** Red and green are only for ended days that had chores. Shapes mark the kind of item. */
export function dayMarks(snap: Snapshot, date: string, today: string): { care: CareMark; shapes: MarkShape[] } {
  const dots = dotsForDate(snap, date, today)
  const care: CareMark = dots.includes('red') ? 'open' : dots.includes('green') ? 'done' : null
  const chores = calendarChores(snap, date)
  const shapes: MarkShape[] = []
  if (chores.some((task) => task.kind === 'feeding')) shapes.push('feed')
  if (chores.some((task) => task.kind !== 'feeding')) shapes.push('task')
  if (eventsOnDate(snap, date).length > 0) shapes.push('visit')
  return { care, shapes }
}

export function appointmentAccessibleName(event: BarnEvent): string {
  const kind = EVENT_LABEL[event.type] ?? 'Appointment'
  return `${formatLong(event.date)}, ${kind.toLowerCase()} appointment`
}

export interface CalendarChoreRow {
  key: string
  date: string
  kind: 'feeding' | 'task'
  title: string
  time: string | null
  detail: string
  done: boolean
  item: OpenItem | null
}

export interface CalendarDayBoard {
  missed: CalendarChoreRow[]
  due: CalendarChoreRow[]
  done: CalendarChoreRow[]
}

/** Animals, a short area note, or the whole barn. */
export function calendarWhere(task: Pick<Task, 'horseIds'>, horses: Horse[], ids: string[], notes: string): string {
  if (task.horseIds.length > 0) return horsePhrase(ids.length > 0 ? ids : task.horseIds, horses, false)
  const area = notes.trim()
  if (area && !area.includes('\n') && area.length <= 48) return area
  return 'Whole barn'
}

function choreRow(snap: Snapshot, task: Task, date: string, today: string, open: OpenItem | null): CalendarChoreRow {
  const occurrence = occurrenceOf(task, date, snap.assignments)
  const ids = open?.openHorseIds ?? task.horseIds
  const feeding = task.kind === 'feeding'
  const item = open ? { ...open, when: date < today ? 'overdue' as const : open.when } : null
  return {
    key: `${task.id}:${date}`,
    date,
    kind: feeding ? 'feeding' : 'task',
    title: task.title,
    time: occurrence.time,
    detail: `${formatTime(occurrence.time)} · ${feeding ? 'Feeding' : 'Task'} · ${calendarWhere(task, snap.horses, ids, occurrence.notes)}`,
    done: !open,
    item,
  }
}

function boardForDate(snap: Snapshot, date: string, today: string): CalendarDayBoard {
  const missed: CalendarChoreRow[] = []
  const due: CalendarChoreRow[] = []
  const done: CalendarChoreRow[] = []
  for (const task of calendarChores(snap, date)) {
    const open = itemFor(task, date, snap.horses, snap.completions, snap.animalFeedings ?? [])
    const row = choreRow(snap, task, date, today, open)
    if (!open) done.push(row)
    else if (date < today) missed.push(row)
    else due.push(row)
  }
  return { missed, due, done }
}

/** The same open, missed, and done split Today uses, for one calendar day. */
export function calendarDayBoard(snap: Snapshot, date: string, now: Date, earlierMissed = false): CalendarDayBoard {
  const today = localDate(now)
  const board = boardForDate(snap, date, today)
  if (!earlierMissed || date !== today) return board
  const missed = arrangeToday(buildToday(snap, now)).missed.flatMap((row) =>
    row.kind === 'task' ? [choreRow(snap, row.item.task, row.item.date, today, row.item)] : [],
  )
  return { missed, due: board.due, done: board.done }
}

export function weekHeading(today: string): { title: string; range: string } {
  return {
    title: 'Next 7 days',
    range: `${formatCompactDate(today)} to ${formatCompactDate(addDays(today, 6))}`,
  }
}

export function groupUpcomingAppointments(
  events: BarnEvent[],
  today: string,
): { date: string; label: string; events: BarnEvent[] }[] {
  const groups: { date: string; label: string; events: BarnEvent[] }[] = []
  for (const event of upcomingAppointments(events, today).upcoming) {
    const last = groups[groups.length - 1]
    if (last && last.date === event.date) last.events.push(event)
    else groups.push({ date: event.date, label: formatAppointmentHeading(event.date), events: [event] })
  }
  return groups
}

export function upcomingAppointments(events: BarnEvent[], today: string): { upcoming: BarnEvent[]; past: BarnEvent[] } {
  const live = events.filter((event) => !event.deletedAt)
  const upcoming = live
    .filter((event) => event.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''))
  const past = live
    .filter((event) => event.date < today)
    .sort((a, b) => b.date.localeCompare(a.date))
  return { upcoming, past }
}

export function subscriptionLine(input: {
  status: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
}): { title: string; detail: string } {
  const when = input.currentPeriodEnd
    ? new Date(input.currentPeriodEnd).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
    : ''
  if (input.status === 'canceled') {
    return { title: 'Subscription ended', detail: when ? `Access ended ${when}.` : 'This subscription has ended.' }
  }
  if (input.cancelAtPeriodEnd) {
    return {
      title: 'Cancels at the end of this period',
      detail: when ? `Ends on ${when}. It will not renew. Access stays on until then.` : 'It will not renew. Access stays on until the period ends.',
    }
  }
  const status = input.status === 'trialing' ? 'Free month' : input.status === 'active' ? 'Active' : input.status ? input.status : 'No subscription yet'
  return {
    title: status,
    detail: when ? `Renews or ends ${when}.` : 'Billing stays with the barn owner.',
  }
}

export interface SetupAnimal {
  id: string
  name: string
  vetName?: string | null
  vetPhone?: string | null
  deletedAt?: string | null
  archived?: boolean
}

/** Animals that still need a meal, a unit, or a vet. Nothing is written. */
export function setupGaps(input: {
  animals: SetupAnimal[]
  mealItems: { horseId: string; deletedAt?: string | null; unit?: string | null; amount?: string | null }[]
  feedings: { horseId: string; deletedAt?: string | null; grain?: string | null }[]
}): string[] {
  const gaps: string[] = []
  for (const animal of input.animals) {
    if (animal.deletedAt || animal.archived) continue
    const meals = input.mealItems.filter((row) => row.horseId === animal.id && !row.deletedAt)
    const picks = input.feedings.filter((row) => row.horseId === animal.id && !row.deletedAt && (row.grain ?? '').trim())
    if (meals.length === 0 && picks.length === 0) gaps.push(`${animal.name} has no meal assigned.`)
    if (meals.some((row) => (row.amount ?? '').trim() && !(row.unit ?? '').trim())) gaps.push(`${animal.name} has a meal amount with no unit.`)
    if (!(animal.vetName ?? '').trim() && !(animal.vetPhone ?? '').trim()) gaps.push(`${animal.name} has no vet contact.`)
  }
  return gaps
}
