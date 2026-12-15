import { addDays } from './dates'
import type { Task } from './types'

export type TaskDeleteKind = 'course' | 'once' | 'recurring'
export type TaskDeleteChoice = 'all' | 'today' | 'future'

/** A medication course, including day 2 of 3, is one task. A daily or weekday chore can stop for one day or from today on. */
export function taskDeleteKind(task: Pick<Task, 'kind' | 'repeat' | 'medDays' | 'spanDays'>): TaskDeleteKind {
  if (task.kind === 'med' && (task.medDays ?? 0) > 0) return 'course'
  if ((task.spanDays ?? 0) > 0) return 'course'
  if (task.repeat.type === 'once') return 'once'
  return 'recurring'
}

/** The owner or a co-owner can delete a task. A missing role is the local owner. */
export function canDeleteTask(input: {
  role: string | null | undefined
  coOwner?: boolean | null
  userId?: string | null
  createdBy?: string | null
}): boolean {
  if (input.coOwner === true) return true
  return input.role === 'owner' || input.role == null
}

export function applyTaskDelete(
  task: Task,
  date: string,
  choice: TaskDeleteChoice,
  userId: string | null,
  now: string,
): Task {
  const kind = taskDeleteKind(task)
  if (kind !== 'recurring' || choice === 'all') {
    return { ...task, deletedAt: now, deletedBy: userId, updatedAt: now }
  }
  if (choice === 'today') {
    const skip = new Set(task.skipDates ?? [])
    skip.add(date)
    return { ...task, skipDates: [...skip], updatedAt: now }
  }
  if (date <= task.startDate) {
    return { ...task, deletedAt: now, deletedBy: userId, updatedAt: now }
  }
  return { ...task, endDate: addDays(date, -1), updatedAt: now }
}
