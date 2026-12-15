import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(
  new URL('../../supabase/migrations/20261202210000_grants_fix.sql', import.meta.url),
  'utf8',
)

describe('members grant fix', () => {
  it('lets a signed-in owner use members and does not open tables to anon', () => {
    expect(sql.toLowerCase()).toContain('grant select, insert, update on table public.members to authenticated')
    expect(sql.toLowerCase()).toContain('revoke all on table public.members from anon')
    expect(sql.toLowerCase()).not.toContain('grant all on all tables in schema public to anon')
    expect(sql.toLowerCase()).toContain('alter table public.members enable row level security')
    expect(sql).toContain('owner_id = auth.uid()')
    expect(sql.toLowerCase()).toContain('grant execute on function public.sitter_open(text) to anon, authenticated')
    expect(sql.toLowerCase()).toContain('revoke all on function public.is_member(uuid) from anon')
  })
})
