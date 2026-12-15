import { minutesOfDay } from '../domain/dates'
import { chipScope, DEFAULT_CHIPS, type NoteChip, type Repeat, type Task, type TaskKind } from '../domain/types'

/**
 * importMissingRows keeps a server row whenever its id is new on the phone.
 * Onboarding mints a fresh id for Morning feed and Evening feed on every device,
 * so a restore can sit a second copy of the same chore beside the one already here.
 * Two chores match on title, kind, clock time, and repeat. Whole barn is the same
 * whether the assignment is empty, missing, or a star. End date and span are not
 * part of the match: Today can show two identical morning rows that differ only there.
 * 7:00 PM and 8:00 PM stay apart. Calendar events are not tied to a task id.
 */

export interface TaskIdentity {
  id: string
  title: string
  kind: TaskKind
  time: string | null
  repeat: Repeat
  horseIds?: readonly string[] | null
  createdAt: string
  deletedAt: string | null
  startDate?: string
  endDate?: string | null
  spanDays?: number | null
}

export interface CompletionPointer {
  id: string
  taskId: string
  deletedAt: string | null
}

export interface ChipIdentity {
  id: string
  label: string
  scope?: 'horse' | 'barn'
  createdAt: string
  deletedAt: string | null
}

export interface DuplicateCleanup {
  retireTaskIds: string[]
  retireChipIds: string[]
  retireAnimalIds: string[]
  retirePersonIds: string[]
  /** Retired task id -> the one completion rows should keep. */
  taskRedirect: Record<string, string>
  animalRedirect: Record<string, string>
  personRedirect: Record<string, string>
  completionUpdates: { id: string; taskId: string }[]
}

export interface NamedRow {
  id: string
  name: string
  createdAt: string
  deletedAt: string | null
  type?: string
}

const DEFAULT_LABELS = new Set(DEFAULT_CHIPS.map((chip) => chip.label.trim().toLowerCase()))

/** Empty, missing, and "*" are the whole barn. A named animal list is not. */
export function wholeBarnKey(horseIds: readonly string[] | null | undefined): string {
  if (!horseIds || horseIds.length === 0) return '*'
  const ids = horseIds.map((id) => String(id).trim()).filter((id) => id && id !== '*')
  if (ids.length === 0) return '*'
  return ids.slice().sort().join(',')
}

export function repeatKey(repeat: Repeat | string | null | undefined): string {
  let value: unknown = repeat
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return 'once'
    }
  }
  if (!value || typeof value !== 'object') return 'daily'
  const record = value as { type?: string; days?: number[] }
  if (record.type === 'weekdays') {
    const days = [...new Set((record.days ?? []).filter((day) => Number.isFinite(day)))].sort((a, b) => a - b)
    if (days.length >= 7) return 'daily'
    return `weekdays:${days.join(',')}`
  }
  if (record.type === 'dates') {
    const dates = [...new Set(((record as { dates?: string[] }).dates ?? []).filter((day) => typeof day === 'string'))].sort()
    return `dates:${dates.join(',')}`
  }
  if (record.type === 'once') return 'once'
  return 'daily'
}

export function clockKey(time: string | null | undefined): string {
  const minutes = minutesOfDay(time ?? null)
  if (minutes > 24 * 60) return ''
  const hour = Math.floor(minutes / 60)
  const minute = minutes % 60
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

export function taskMatchKey(task: TaskIdentity): string {
  const title = task.title.trim().toLowerCase().replace(/\s+/g, ' ')
  return `${task.kind}|${title}|${clockKey(task.time)}|${repeatKey(task.repeat)}|${wholeBarnKey(task.horseIds)}`
}

/**
 * Do not put a removed feeding back. Restoring the only copy of a time made the
 * row vanish and then return when someone tapped remove.
 * The 7:00 PM Evening feed stays because it is still the live row.
 */
export function feedingIdsToRestore(_tasks: TaskIdentity[], _today: string): string[] {
  return []
}

export function animalMatchKey(animal: NamedRow): string {
  const name = animal.name.trim().toLowerCase().replace(/\s+/g, ' ')
  return `${animal.type ?? 'horse'}|${name}`
}

export function personMatchKey(person: NamedRow): string {
  return person.name.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function remapIds(ids: readonly string[] | null | undefined, redirect: Record<string, string>): string[] {
  if (!ids) return []
  return [...new Set(ids.map((id) => redirect[id] ?? id).filter((id) => id && id !== '*'))]
}

export function shouldSeedDefaultTasks(tasks: { deletedAt: string | null }[]): boolean {
  return tasks.every((task) => Boolean(task.deletedAt))
}

/** A server soft-delete hides the phone's copy. A newer local edit is left alone. */
export function shouldApplyRemoteDelete(
  local: { deletedAt: string | null; updatedAt: string },
  remote: { deletedAt: string | null; updatedAt: string },
): boolean {
  return Boolean(remote.deletedAt) && !local.deletedAt && remote.updatedAt >= local.updatedAt
}

export function planDuplicateCleanup(input: {
  tasks: TaskIdentity[]
  completions: CompletionPointer[]
  chips: ChipIdentity[]
  horses?: NamedRow[]
  people?: NamedRow[]
  serverTaskIds?: Iterable<string>
  serverChipIds?: Iterable<string>
  serverAnimalIds?: Iterable<string>
  serverPeopleIds?: Iterable<string>
  today?: string
}): DuplicateCleanup {
  const taskRedirect: Record<string, string> = {}
  const retireTaskIds: string[] = []
  for (const group of groupLive(input.tasks, taskMatchKey)) {
    const keep = chooseCanonical(group, input.serverTaskIds, input.today)
    for (const extra of group) {
      if (extra.id === keep.id) continue
      retireTaskIds.push(extra.id)
      taskRedirect[extra.id] = keep.id
    }
  }
  const retireChipIds: string[] = []
  const defaults = input.chips.filter((chip) => DEFAULT_LABELS.has(chip.label.trim().toLowerCase()))
  for (const group of groupLive(defaults, chipMatchKey)) {
    const keep = chooseCanonical(group, input.serverChipIds)
    for (const extra of group) {
      if (extra.id !== keep.id) retireChipIds.push(extra.id)
    }
  }
  retireEightPmEvening(input.tasks, retireTaskIds, taskRedirect, input.serverTaskIds, input.today)
  const animalRedirect: Record<string, string> = {}
  const retireAnimalIds = retireNamed(input.horses ?? [], animalMatchKey, input.serverAnimalIds, input.today, animalRedirect)
  const personRedirect: Record<string, string> = {}
  const retirePersonIds = retireNamed(input.people ?? [], personMatchKey, input.serverPeopleIds, input.today, personRedirect)
  const completionUpdates = input.completions.flatMap((row) => {
    const taskId = taskRedirect[row.taskId]
    return taskId ? [{ id: row.id, taskId }] : []
  })
  return {
    retireTaskIds,
    retireChipIds,
    retireAnimalIds,
    retirePersonIds,
    taskRedirect,
    animalRedirect,
    personRedirect,
    completionUpdates,
  }
}

/** 8:00 PM Evening feed is a second row. The real one is 7:00 PM. Different times are not otherwise merged. */
function retireEightPmEvening(
  tasks: TaskIdentity[],
  retireTaskIds: string[],
  taskRedirect: Record<string, string>,
  serverIds: Iterable<string> | undefined,
  today: string | undefined,
): void {
  const live = (task: TaskIdentity) => !task.deletedAt && !retireTaskIds.includes(task.id)
  const evening = tasks.filter((task) => live(task) && isWholeBarnEvening(task))
  const seven = evening.filter((task) => clockKey(task.time) === '19:00')
  const eight = evening.filter((task) => clockKey(task.time) === '20:00')
  if (seven.length === 0 || eight.length === 0) return
  const keep = chooseCanonical(seven, serverIds, today)
  for (const extra of eight) {
    retireTaskIds.push(extra.id)
    taskRedirect[extra.id] = keep.id
  }
}

function isWholeBarnEvening(task: TaskIdentity): boolean {
  const title = task.title.trim().toLowerCase().replace(/\s+/g, ' ')
  return task.kind === 'feeding' && title === 'evening feed' && wholeBarnKey(task.horseIds) === '*' && repeatKey(task.repeat) === 'daily'
}

function retireNamed(
  rows: NamedRow[],
  keyOf: (row: NamedRow) => string,
  serverIds: Iterable<string> | undefined,
  today: string | undefined,
  redirect: Record<string, string>,
): string[] {
  const retire: string[] = []
  for (const group of groupLive(rows.filter((row) => row.name.trim()), keyOf)) {
    const keep = chooseCanonical(group, serverIds, today)
    for (const extra of group) {
      if (extra.id === keep.id) continue
      retire.push(extra.id)
      redirect[extra.id] = keep.id
    }
  }
  return retire
}

function chipMatchKey(chip: ChipIdentity): string {
  const scope = chip.scope ?? chipScope(chip as NoteChip)
  return `${chip.label.trim().toLowerCase()}|${scope}`
}

function groupLive<T extends { id: string; deletedAt: string | null }>(
  rows: T[],
  keyOf: (row: T) => string,
): T[][] {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    if (row.deletedAt) continue
    const key = keyOf(row)
    const list = groups.get(key)
    if (list) list.push(row)
    else groups.set(key, [row])
  }
  return [...groups.values()].filter((group) => group.length > 1)
}

/** Prefer a row the server already has. Among those, the oldest created time, then the id. */
function chooseCanonical<T extends { id: string; createdAt: string } & Partial<Pick<TaskIdentity, 'startDate' | 'endDate' | 'spanDays'>>>(
  group: T[],
  serverIds: Iterable<string> | undefined,
  today?: string,
): T {
  const known = serverIds ? new Set(serverIds) : null
  return [...group].sort((a, b) => {
    const activeA = !today || occursOnDay(a, today) ? 0 : 1
    const activeB = !today || occursOnDay(b, today) ? 0 : 1
    if (activeA !== activeB) return activeA - activeB
    const serverA = known ? (known.has(a.id) ? 0 : 1) : 0
    const serverB = known ? (known.has(b.id) ? 0 : 1) : 0
    if (serverA !== serverB) return serverA - serverB
    return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
  })[0]
}

function occursOnDay(task: Partial<Pick<TaskIdentity, 'startDate' | 'endDate' | 'spanDays'>>, today: string): boolean {
  if (task.startDate && task.startDate > today) return false
  if (task.endDate && task.endDate < today) return false
  if (task.spanDays && task.spanDays > 0 && task.startDate) {
    const end = addDaysIso(task.startDate, task.spanDays - 1)
    if (today > end) return false
  }
  return true
}

function addDaysIso(iso: string, days: number): string {
  const [year, month, day] = iso.split('-').map(Number)
  const date = new Date(year ?? 2026, (month ?? 1) - 1, day ?? 1)
  date.setDate(date.getDate() + days)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function defaultFeedTask(input: {
  id: string
  title: string
  time: string
  startDate: string
  createdAt: string
  deviceId: string
}): Task {
  return {
    id: input.id,
    title: input.title,
    kind: 'feeding',
    horseIds: [],
    time: input.time,
    startDate: input.startDate,
    repeat: { type: 'daily' },
    pinToTodayOn: null,
    showOnCalendar: false,
    alerts: true,
    medDays: null,
    dose: null,
    notes: '',
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: input.deviceId,
  }
}
