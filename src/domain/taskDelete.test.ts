import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { occursOn } from './schedule'
import { applyTaskDelete, canDeleteTask, taskDeleteKind } from './taskDelete'
import type { Task } from './types'

function task(partial: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    title: 'Clean stalls',
    kind: 'care',
    horseIds: [],
    time: '17:00',
    startDate: '2026-12-01',
    repeat: { type: 'daily' },
    pinToTodayOn: null,
    showOnCalendar: false,
    alerts: true,
    medDays: null,
    dose: null,
    notes: '',
    endDate: null,
    spanDays: null,
    skipDates: [],
    createdBy: 'helper-1',
    deletedBy: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

describe('who can delete a task', () => {
  it('lets the owner and the person who added it, and not another family member', () => {
    expect(canDeleteTask({ role: 'owner', userId: 'owner-1', createdBy: 'helper-1' })).toBe(true)
    expect(canDeleteTask({ role: 'helper', userId: 'helper-1', createdBy: 'helper-1' })).toBe(false)
    expect(canDeleteTask({ role: 'helper', userId: 'helper-2', createdBy: 'helper-1' })).toBe(false)
    expect(canDeleteTask({ role: 'helper', userId: 'helper-2', createdBy: null })).toBe(false)
    expect(canDeleteTask({ role: null, userId: null, createdBy: null })).toBe(true)
  })
})

describe('deleting a task', () => {
  const now = '2026-12-03T18:00:00.000Z'

  it('soft-deletes a one-off and a whole medication course', () => {
    expect(taskDeleteKind(task({ repeat: { type: 'once' } }))).toBe('once')
    expect(taskDeleteKind(task({ kind: 'med', medDays: 3, repeat: { type: 'daily' } }))).toBe('course')
    const once = applyTaskDelete(task({ repeat: { type: 'once' }, startDate: '2026-12-03' }), '2026-12-03', 'all', 'owner-1', now)
    expect(once.deletedAt).toBe(now)
    expect(once.deletedBy).toBe('owner-1')
    expect(occursOn(once, '2026-12-03')).toBe(false)
    const course = applyTaskDelete(
      task({ kind: 'med', medDays: 3, startDate: '2026-12-02', repeat: { type: 'daily' } }),
      '2026-12-03',
      'all',
      'owner-1',
      now,
    )
    expect(course.deletedAt).toBe(now)
    expect(occursOn(course, '2026-12-02')).toBe(false)
    expect(occursOn(course, '2026-12-04')).toBe(false)
  })

  it('hides one day of a repeat, or stops today and every later day', () => {
    const daily = task()
    expect(taskDeleteKind(daily)).toBe('recurring')
    const today = applyTaskDelete(daily, '2026-12-03', 'today', 'helper-1', now)
    expect(today.deletedAt).toBeNull()
    expect(occursOn(today, '2026-12-03')).toBe(false)
    expect(occursOn(today, '2026-12-04')).toBe(true)
    const future = applyTaskDelete(daily, '2026-12-03', 'future', 'helper-1', now)
    expect(future.deletedAt).toBeNull()
    expect(future.endDate).toBe('2026-12-02')
    expect(occursOn(future, '2026-12-02')).toBe(true)
    expect(occursOn(future, '2026-12-03')).toBe(false)
  })

  it('keeps the rule in the database trigger', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261203170000_task_soft_delete.sql', import.meta.url), 'utf8')
    expect(sql).toContain('deleted_by')
    expect(sql).toContain('created_by')
    expect(sql).toContain('skip_dates')
    expect(sql).toContain('search_path = public')
    expect(sql.toLowerCase()).not.toContain('delete from public.tasks')
    expect(sql).toContain('Only the owner or the person who added this task can delete it')
  })
})
