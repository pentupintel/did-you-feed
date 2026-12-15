import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { assignChoices, assignablePeople, canAssignOn, canEditAssign, occurrenceOf, planTaskEdit, taskRepeats } from './assign'
import type { Person, Task, TaskAssignment } from './types'

const task: Task = {
  id: 'feed',
  title: 'Evening feed',
  kind: 'feeding',
  horseIds: [],
  time: '19:00',
  startDate: '2026-12-01',
  repeat: { type: 'daily' },
  pinToTodayOn: null,
  showOnCalendar: false,
  alerts: true,
  medDays: null,
  dose: null,
  notes: 'Hay first',
  assigneePersonId: null,
  assigneeName: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
  syncStatus: 'local',
  deviceId: 'phone',
}

const person = (id: string, name: string): Person => ({
  id,
  name,
  role: 'helper',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  deletedAt: null,
  syncStatus: 'local',
  deviceId: 'phone',
})

describe('who may edit or assign', () => {
  it('allows only the barn owner', () => {
    expect(canEditAssign('owner')).toBe(true)
    expect(canEditAssign(null)).toBe(true)
    expect(canEditAssign('helper')).toBe(false)
  })

  it('blocks a family member from saving an edit or an assignment', () => {
    const result = planTaskEdit({
      role: 'helper',
      today: '2026-12-04',
      date: '2026-12-04',
      task,
      rows: [],
      scope: 'day',
      personId: 'kennah',
      assigneeName: 'Kennah',
      title: 'Evening feed',
      time: '19:30',
      notes: 'Hay first',
      horseIds: [],
      now: '2026-12-04T12:00:00.000Z',
      deviceId: 'phone',
      assignmentId: 'row-1',
    })
    expect(result).toEqual({ ok: false, reason: 'not-owner' })
  })

  it('keeps past days read-only', () => {
    expect(canAssignOn('2026-12-03', '2026-12-04')).toBe(false)
    expect(canAssignOn('2026-12-04', '2026-12-04')).toBe(true)
    expect(canAssignOn('2026-12-06', '2026-12-04')).toBe(true)
    const result = planTaskEdit({
      role: 'owner',
      today: '2026-12-04',
      date: '2026-12-03',
      task,
      rows: [],
      scope: 'day',
      personId: 'kennah',
      assigneeName: 'Kennah',
      title: 'Evening feed',
      time: '19:00',
      notes: 'Hay first',
      horseIds: [],
      now: '2026-12-04T12:00:00.000Z',
      deviceId: 'phone',
      assignmentId: 'row-1',
    })
    expect(result).toEqual({ ok: false, reason: 'past' })
  })
})

describe('one day or every time', () => {
  it('stores just this day without changing the repeating chore', () => {
    const result = planTaskEdit({
      role: 'owner',
      today: '2026-12-04',
      date: '2026-12-06',
      task,
      rows: [],
      scope: 'day',
      personId: 'kennah',
      assigneeName: 'Kennah',
      title: 'Evening feed',
      time: '20:00',
      notes: 'Soak the hay',
      horseIds: [],
      now: '2026-12-04T12:00:00.000Z',
      deviceId: 'phone',
      assignmentId: 'row-1',
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.task.time).toBe('19:00')
    expect(result.task.notes).toBe('Hay first')
    expect(result.task.assigneePersonId ?? null).toBeNull()
    expect(result.assignment).toMatchObject({
      taskId: 'feed',
      date: '2026-12-06',
      personId: 'kennah',
      assigneeName: 'Kennah',
      time: '20:00',
      notes: 'Soak the hay',
      deletedAt: null,
    })
  })

  it('sets the usual person and clears a day row when it is every time', () => {
    const day: TaskAssignment = {
      id: 'row-1',
      taskId: 'feed',
      date: '2026-12-04',
      personId: 'sam',
      assigneeName: 'Sam',
      time: '18:00',
      notes: 'Early',
      createdAt: '2026-12-02T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
      deletedAt: null,
      syncStatus: 'local',
      deviceId: 'phone',
    }
    const result = planTaskEdit({
      role: 'owner',
      today: '2026-12-04',
      date: '2026-12-04',
      task,
      rows: [day],
      scope: 'always',
      personId: 'kennah',
      assigneeName: 'Kennah',
      title: 'Night feed',
      time: '19:30',
      notes: 'Hay first',
      horseIds: ['maple'],
      now: '2026-12-04T12:00:00.000Z',
      deviceId: 'phone',
      assignmentId: 'unused',
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.task).toMatchObject({
      title: 'Night feed',
      time: '19:30',
      horseIds: ['maple'],
      assigneePersonId: 'kennah',
      assigneeName: 'Kennah',
    })
    expect(result.assignment?.deletedAt).toBe('2026-12-04T12:00:00.000Z')
  })

  it('uses the day row on Today and on that calendar day', () => {
    const day: TaskAssignment = {
      id: 'row-1',
      taskId: 'feed',
      date: '2026-12-06',
      personId: 'kennah',
      assigneeName: 'Kennah',
      time: '20:00',
      notes: 'Soak the hay',
      createdAt: '2026-12-04T00:00:00.000Z',
      updatedAt: '2026-12-04T00:00:00.000Z',
      deletedAt: null,
      syncStatus: 'local',
      deviceId: 'phone',
    }
    expect(occurrenceOf(task, '2026-12-06', [day])).toMatchObject({
      personId: 'kennah',
      assigneeName: 'Kennah',
      time: '20:00',
      notes: 'Soak the hay',
    })
    expect(occurrenceOf({ ...task, assigneePersonId: 'sam', assigneeName: 'Sam' }, '2026-12-05', [day])).toMatchObject({
      personId: 'sam',
      time: '19:00',
    })
    expect(taskRepeats(task)).toBe(true)
    expect(taskRepeats({ ...task, repeat: { type: 'once' } })).toBe(false)
  })

  it('keeps one owner chip when the member row is the username', () => {
    const janet = { ...person('janet', 'Janet'), role: 'owner' as const }
    expect(
      assignablePeople(
        [janet, person('kennah', 'Kennah')],
        [
          { id: 'owner-member', name: 'janetsmith26', removedAt: null, role: 'owner', userId: 'user-1' },
          { id: 'helper-member', name: 'Sam', removedAt: null, role: 'helper', userId: 'user-2' },
        ],
        'user-1',
      ),
    ).toEqual([
      // Build 115: Kennah is a label name with no login, so it is not offered.
      { id: 'janet', name: 'Janet' },
      { id: 'helper-member', name: 'Sam' },
    ])
  })

  it('lists members with logins, not a removed member or a label name', () => {
    expect(
      assignablePeople([{ ...person('p1', 'Caroline'), role: 'owner' }, person('p-label', 'Emma')], [
        { id: 'm1', name: 'Kennah', removedAt: null },
        { id: 'm2', name: 'Caroline', removedAt: null, role: 'owner' },
        { id: 'm3', name: 'Old', removedAt: '2026-12-01T00:00:00.000Z' },
      ]),
    ).toEqual([
      { id: 'p1', name: 'Caroline' },
      { id: 'm1', name: 'Kennah' },
    ])
  })

  it('keeps the people rows of a barn that has no member rows yet', () => {
    expect(assignablePeople([person('p1', 'Caroline'), person('p2', 'Mike')], [])).toEqual([
      { id: 'p1', name: 'Caroline' },
      { id: 'p2', name: 'Mike' },
    ])
  })

  it('keeps an older label assignment as the current chip, and drops it once someone else is picked', () => {
    const owner = { ...person('p-owner', 'Janet'), role: 'owner' as const }
    const members = [
      { id: 'm-owner', name: 'Janet', removedAt: null, role: 'owner' as const, userId: 'u1' },
      { id: 'm-sam', name: 'Sam', removedAt: null, role: 'helper' as const, userId: 'u2' },
    ]
    const people = [owner, person('p-emma', 'Emma')]
    expect(assignChoices(people, members, 'u1', { id: 'p-emma', name: 'Emma' })).toEqual([
      { id: 'p-emma', name: 'Emma' },
      { id: 'p-owner', name: 'Janet' },
      { id: 'm-sam', name: 'Sam' },
    ])
    expect(assignChoices(people, members, 'u1', { id: null, name: null })).toEqual([
      { id: 'p-owner', name: 'Janet' },
      { id: 'm-sam', name: 'Sam' },
    ])
    expect(assignChoices(people, members, 'u1', { id: 'm-sam', name: 'Sam' })).toHaveLength(2)
    const sheet = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    expect(sheet).toContain('{assignChoices.map((person) => (')
    expect(sheet).toContain('saving an edit keeps it as it was')
  })
})

describe('assignment rules in SQL', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261204120000_task_assignments.sql', import.meta.url), 'utf8')

  it('lets only the barn owner write assignments or edit the chore', () => {
    expect(sql).toContain('public.is_owner(barn_id)')
    expect(sql).toContain('public.is_member(barn_id)')
    expect(sql).toContain('revoke delete on table public.task_assignments from authenticated')
    expect(sql).toContain('Only the barn owner can edit or assign this task')
    expect(sql).not.toMatch(/delete from public\.task_assignments/i)
  })
})
