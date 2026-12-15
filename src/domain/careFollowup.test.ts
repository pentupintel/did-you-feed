import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { canEditAssign } from './assign'
import { careRefusalCopy, feedingChangeBlocked } from './careRefusal'
import { canCancelBilling, canEditAnimalCare, canManageBarn } from './memberAccess'
import { canDeleteTask } from './taskDelete'
import { confirmChanges, isPermissionDenied } from '../data/syncPlan'
import type { OutboxEntry } from './types'

function outsideRoutines(sql: string): string {
  let outside = true
  let text = ''
  for (let i = 0; i < sql.length; i += 1) {
    if (sql.startsWith('$$', i)) {
      outside = !outside
      i += 1
      continue
    }
    if (outside) text += sql[i]
  }
  return text
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
}

describe('care follow-up', () => {
  it('hides feeding from helpers and blocks kind changes', () => {
    expect(feedingChangeBlocked({ role: 'helper', previousKind: null, nextKind: 'care' })).toBe(false)
    expect(feedingChangeBlocked({ role: 'helper', previousKind: null, nextKind: 'feeding' })).toBe(true)
    expect(feedingChangeBlocked({ role: 'helper', previousKind: 'feeding', nextKind: 'care' })).toBe(true)
    expect(feedingChangeBlocked({ role: 'helper', previousKind: 'care', nextKind: 'feeding' })).toBe(true)
    expect(feedingChangeBlocked({ role: 'helper', coOwner: true, previousKind: 'feeding', nextKind: 'care' })).toBe(false)
    const sheet = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    expect(sheet).toContain("option.id !== 'feeding' || canFeed")
    expect(sheet).toContain("existingTask?.kind ?? (canFeed ? 'feeding' : 'care')")
  })

  it('lets a co-owner edit care and keeps billing and access changes with the owner', () => {
    expect(canEditAnimalCare('helper', true)).toBe(true)
    expect(canEditAssign('helper', true)).toBe(true)
    expect(canDeleteTask({ role: 'helper', coOwner: true })).toBe(true)
    expect(canEditAssign('helper')).toBe(false)
    expect(canDeleteTask({ role: 'helper' })).toBe(false)
    expect(canCancelBilling('helper', true)).toBe(false)
    expect(canManageBarn('helper')).toBe(false)
    expect(canManageBarn('owner')).toBe(true)
  })

  it('keeps a refused care write on the phone and says so', async () => {
    const error = Object.assign(new Error('Only the barn owner can change a feeding'), { code: 'P0001' })
    expect(careRefusalCopy(error)).toMatch(/stays on this phone/)
    expect(careRefusalCopy(new Error('Only the barn owner can change animal care'))).toMatch(/co-owner/)
    const entry: OutboxEntry = {
      id: 'feed-1',
      entity: 'tasks',
      entityId: 'chore',
      op: 'upsert',
      payload: { id: 'chore', kind: 'feeding' },
      createdAt: '1',
    }
    const result = await confirmChanges([entry], async () => {
      throw error
    })
    expect(result.confirmed).toEqual([])
    expect(result.denied).toBe(true)
    const blocked = Object.assign(new Error('new row violates row-level security policy'), { code: '42501' })
    expect(careRefusalCopy(blocked)).toMatch(/stays on this phone/)
    expect(careRefusalCopy({ message: 'The barn did not keep that change' })).toMatch(/stays on this phone/)
    expect(careRefusalCopy(new Error('not allowed'))).toBeNull()
    const empty = await confirmChanges(
      [{ id: 'empty-1', entity: 'tasks', entityId: 'chore-2', op: 'upsert', payload: { id: 'chore-2' }, createdAt: '2' }],
      async () => {
        throw blocked
      },
    )
    expect(empty.confirmed).toEqual([])
    expect(empty.denied).toBe(true)
    expect(careRefusalCopy(new Error('Could not save that yet'))).toBeNull()
    expect(isPermissionDenied(new Error('Could not save that yet'))).toBe(false)
    const adopted = await confirmChanges(
      [{ id: 'adopt-1', entity: 'tasks', entityId: 'chore-3', op: 'upsert', payload: { id: 'chore-3' }, createdAt: '3' }],
      async () => {},
    )
    expect(adopted.confirmed).toEqual(['adopt-1'])
    expect(adopted.denied).not.toBe(true)
    const queued = await confirmChanges(
      [{ id: 'retry-1', entity: 'tasks', entityId: 'chore-4', op: 'upsert', payload: { id: 'chore-4' }, createdAt: '4' }],
      async () => {
        throw new Error('Could not save that yet')
      },
    )
    expect(queued.confirmed).toEqual([])
    expect(queued.denied).not.toBe(true)
    expect(queued.failed).toBe(true)
  })

  it('updates the unapplied care layout without rewriting rows or the live safe-care file', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261210180000_care_layout.sql', import.meta.url), 'utf8')
    const safe = readFileSync(new URL('../../supabase/migrations/20261210140000_safe_care.sql', import.meta.url), 'utf8')
    expect(sql).toContain('is_co_owner')
    const animalsGuard = sql.indexOf("if tg_table_name = 'animals' then")
    const photoCheck = sql.indexOf('new.photo_path is distinct from old.photo_path')
    expect(animalsGuard).toBeGreaterThan(0)
    expect(photoCheck).toBeGreaterThan(animalsGuard)
    expect(sql).toContain('guard_task_edit')
    expect(sql).toContain('rides_co_owner_update')
    expect(sql).toContain('task_assignments_co_owner_insert')
    expect(sql).toContain('ask_water_checked is distinct from old.ask_water_checked')
    const barnGuard = sql.slice(sql.indexOf('function public.guard_barn_co_owner'))
    expect(barnGuard).toContain('new.created_at is not distinct from old.created_at')
    expect(barnGuard).toContain('new.updated_at > old.updated_at')
    expect(barnGuard.indexOf('ask_water_checked is distinct from old.ask_water_checked')).toBeLessThan(
      barnGuard.indexOf('new.created_at is not distinct from old.created_at'),
    )
    expect(sql).not.toContain('is_co_owner(row.barn_id)')
    expect(sql).toContain("old.kind = 'feeding'")
    expect(sql).toContain('guard_task_delete')
    expect(sql).toContain('reject_helper_animal_hide')
    expect(sql).toContain('reject_helper_soft_delete')
    expect(sql).toContain('tasks_co_owner_update')
    expect(sql).toContain('if not public.is_owner(row.barn_id)')
    expect(sql).not.toContain('is_co_owner(row.barn_id)')
    const body = outsideRoutines(sql)
    expect(body.toLowerCase()).not.toMatch(/^\s*update\b/m)
    expect(body.toLowerCase()).not.toMatch(/^\s*delete\b/m)
    expect(body.toLowerCase()).not.toMatch(/^\s*drop\b/m)
    expect(safe).toContain('reject_member_care_write')
    expect(safe).not.toContain('is_co_owner')
    expect(safe).not.toContain('photo_path')
  })
})
