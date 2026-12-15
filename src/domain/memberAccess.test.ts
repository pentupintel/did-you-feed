import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { canEditBarnContent, canManageBarn } from './memberAccess'

const sql = readFileSync(
  new URL('../../supabase/migrations/20261202250000_member_writes.sql', import.meta.url),
  'utf8',
)

describe('family members can edit the barn', () => {
  it('lets a helper change chores, animals, and events, and leaves access to the owner', () => {
    expect(canEditBarnContent('helper')).toBe(true)
    expect(canEditBarnContent('owner')).toBe(true)
    expect(canEditBarnContent('sitter')).toBe(true)
    expect(canManageBarn('sitter')).toBe(false)
    expect(canManageBarn('helper')).toBe(false)
    expect(canManageBarn('owner')).toBe(true)
    expect(canManageBarn(null)).toBe(true)
  })

  it('grants members insert and update on their barn, with no hard delete', () => {
    const text = sql.toLowerCase()
    for (const table of ['animals', 'tasks', 'events', 'chips']) {
      expect(text).toContain(`create policy ${table}_member_insert on public.${table}`)
      expect(text).toContain(`create policy ${table}_member_update on public.${table}`)
      expect(text).toContain(`revoke delete on table public.${table} from authenticated`)
    }
    expect(text).toContain('with check (public.is_member(barn_id))')
    expect(text).not.toContain('for all')
    expect(text).not.toContain('for delete')
    expect(text).not.toContain('to anon')
    expect(text).toContain('people_write')
    expect(text).toContain('barns_update')
    expect(text).toContain('members_update')
  })
})
