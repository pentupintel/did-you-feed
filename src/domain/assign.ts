import type { BarnRole } from './memberAccess'
import type { BarnMember, Person, Task, TaskAssignment } from './types'

/** Editing and assigning a chore is the owner or a co-owner. A local barn with no role yet is the owner. */
export function canEditAssign(role: BarnRole, coOwner?: boolean | null): boolean {
  if (coOwner === true) return true
  return (role ?? 'owner') === 'owner'
}

export function taskRepeats(task: Pick<Task, 'repeat' | 'medDays' | 'spanDays'>): boolean {
  if (task.repeat.type === 'dates') return task.repeat.dates.length > 1
  if (task.repeat.type !== 'once') return true
  if ((task.medDays ?? 0) > 1) return true
  if ((task.spanDays ?? 0) > 1) return true
  return false
}

/** Past days keep the record. Today and later can be assigned. */
export function canAssignOn(date: string, today: string): boolean {
  return date >= today
}

export function liveAssignment(rows: TaskAssignment[] | undefined, taskId: string, date: string): TaskAssignment | null {
  const matches = (rows ?? []).filter((row) => !row.deletedAt && row.taskId === taskId && row.date === date)
  return matches.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null
}

export interface Occurrence {
  personId: string | null
  assigneeName: string | null
  time: string | null
  notes: string
}

/** The day row wins. Otherwise the chore's usual person, time, and notes. */
export function occurrenceOf(task: Task, date: string, rows: TaskAssignment[] | undefined): Occurrence {
  const day = liveAssignment(rows, task.id, date)
  if (day) {
    return {
      personId: day.personId,
      assigneeName: day.personId ? day.assigneeName : null,
      time: day.time ?? task.time,
      notes: day.notes ?? task.notes,
    }
  }
  return {
    personId: task.assigneePersonId ?? null,
    assigneeName: task.assigneePersonId ? (task.assigneeName ?? null) : null,
    time: task.time,
    notes: task.notes,
  }
}

export function assigneeLabel(personId: string | null, name: string | null): string | null {
  if (!personId) return null
  const clean = name?.trim()
  return clean || null
}

function isOwnerMember(member: BarnMember, ownerUserId: string | null): boolean {
  if (member.role === 'owner') return true
  return Boolean(ownerUserId && member.userId && member.userId === ownerUserId)
}

/**
 * People who can be picked: the barn owner and everyone with a login (helpers, co-owners, sitters).
 * Label names from the old Names list are not offered. The owner is the people row, not a second username chip.
 * A barn with no member rows yet (not linked) keeps its people rows, so the list is never empty by mistake.
 */
export function assignablePeople(
  people: Person[],
  members: BarnMember[] = [],
  ownerUserId: string | null = null,
): { id: string; name: string }[] {
  const liveMembers = members.filter((member) => !member.removedAt)
  const live = people.filter(
    (person) => !person.deletedAt && person.name.trim() && (liveMembers.length === 0 || person.role === 'owner'),
  )
  const ownerPerson = live.some((person) => person.role === 'owner')
  const list = live.map((person) => ({ id: person.id, name: person.name.trim() }))
  const seen = new Set(list.map((person) => person.name.toLowerCase()))
  for (const member of liveMembers) {
    if (ownerPerson && isOwnerMember(member, ownerUserId)) continue
    const name = member.name.trim()
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    list.push({ id: member.id, name })
  }
  return list.sort((a, b) => a.name.localeCompare(b.name))
}

export type AssignScope = 'day' | 'always'

export function planTaskEdit(input: {
  role: BarnRole
  coOwner?: boolean | null
  today: string
  date: string
  task: Task
  rows: TaskAssignment[] | undefined
  scope: AssignScope
  personId: string | null
  assigneeName: string | null
  title: string
  time: string | null
  notes: string
  horseIds: string[]
  now: string
  deviceId: string
  assignmentId: string
}): { ok: false; reason: 'not-owner' | 'past' } | { ok: true; task: Task; assignment: TaskAssignment | null } {
  if (!canEditAssign(input.role, input.coOwner)) return { ok: false, reason: 'not-owner' }
  if (!canAssignOn(input.date, input.today)) return { ok: false, reason: 'past' }
  const name = input.personId ? input.assigneeName : null
  const task: Task = {
    ...input.task,
    title: input.title.trim(),
    horseIds: input.horseIds,
    updatedAt: input.now,
  }
  const existing = liveAssignment(input.rows, input.task.id, input.date)
  if (input.scope === 'always' || !taskRepeats(input.task)) {
    return {
      ok: true,
      task: {
        ...task,
        time: input.time,
        notes: input.notes,
        assigneePersonId: input.personId,
        assigneeName: name,
      },
      assignment: existing ? { ...existing, deletedAt: input.now, updatedAt: input.now } : null,
    }
  }
  return {
    ok: true,
    task,
    assignment: {
      id: existing?.id ?? input.assignmentId,
      taskId: input.task.id,
      date: input.date,
      personId: input.personId,
      assigneeName: name,
      time: input.time,
      notes: input.notes,
      createdAt: existing?.createdAt ?? input.now,
      updatedAt: input.now,
      deletedAt: null,
      syncStatus: 'local',
      deviceId: input.deviceId,
    },
  }
}

/**
 * The Assign to chips. Same as assignablePeople, plus the chore's current assignee when that is an
 * older label name, so the chip stays selected and saving does not quietly clear it.
 */
export function assignChoices(
  people: Person[],
  members: BarnMember[] = [],
  ownerUserId: string | null = null,
  current: { id: string | null; name: string | null } = { id: null, name: null },
): { id: string; name: string }[] {
  const list = assignablePeople(people, members, ownerUserId)
  const name = current.name?.trim() ?? ''
  if (!current.id || !name || list.some((person) => person.id === current.id)) return list
  return [...list, { id: current.id, name }].sort((a, b) => a.name.localeCompare(b.name))
}
