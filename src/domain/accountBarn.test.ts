import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { hideBarnWhileSwitching, mustClearLocalBarn, trustedBarnId } from './accountBarn'

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../supabase/migrations')

describe('switching accounts drops the previous barn', () => {
  it('clears on sign-out and when a different email signs in', () => {
    expect(
      mustClearLocalBarn({
        previousUserId: 'caroline',
        nextUserId: null,
        localBarnId: 'barn-1',
        hasBarnContent: true,
        memberBarnIds: [],
        ownedBarnId: null,
      }),
    ).toBe(true)
    expect(
      mustClearLocalBarn({
        previousUserId: 'caroline',
        nextUserId: 'new-person',
        localBarnId: 'barn-1',
        hasBarnContent: true,
        memberBarnIds: ['barn-1'],
        ownedBarnId: 'barn-1',
      }),
    ).toBe(true)
  })

  it('does not keep a stored barn id unless this login is a member or the owner', () => {
    expect(trustedBarnId('barn-1', [], null)).toBeNull()
    expect(trustedBarnId('barn-1', ['barn-1'], null)).toBe('barn-1')
    expect(trustedBarnId('barn-1', [], 'barn-1')).toBe('barn-1')
    expect(
      mustClearLocalBarn({
        previousUserId: null,
        nextUserId: 'new-person',
        localBarnId: 'barn-1',
        hasBarnContent: true,
        memberBarnIds: [],
        ownedBarnId: null,
      }),
    ).toBe(true)
  })

  it('clears leftover horses after a sign-out that only forgot the account id', () => {
    expect(
      mustClearLocalBarn({
        previousUserId: null,
        nextUserId: 'new-person',
        localBarnId: null,
        hasBarnContent: true,
        memberBarnIds: [],
        ownedBarnId: null,
      }),
    ).toBe(true)
  })

  it('keeps the barn for the same member and shows nothing from the previous person while switching', () => {
    expect(
      mustClearLocalBarn({
        previousUserId: 'caroline',
        nextUserId: 'caroline',
        localBarnId: 'barn-1',
        hasBarnContent: true,
        memberBarnIds: ['barn-1'],
        ownedBarnId: 'barn-1',
      }),
    ).toBe(false)
    expect(hideBarnWhileSwitching({ sessionUserId: 'new-person', localUserId: 'caroline' })).toBe(true)
    expect(hideBarnWhileSwitching({ sessionUserId: 'caroline', localUserId: 'caroline' })).toBe(false)
    expect(hideBarnWhileSwitching({ sessionUserId: 'new-person', localUserId: null })).toBe(false)
  })
})

describe('row policies do not open a barn to every login', () => {
  const sql = readdirSync(migrationsDir)
    .filter((name) => name.endsWith('.sql'))
    .map((name) => readFileSync(join(migrationsDir, name), 'utf8'))
    .join('\n')
    .toLowerCase()

  it('never uses a policy of true, and is_member checks auth.uid()', () => {
    expect(sql).not.toMatch(/using\s*\(\s*true\s*\)/)
    expect(sql).not.toMatch(/with check\s*\(\s*true\s*\)/)
    expect(sql).toContain('m.user_id = auth.uid()')
    for (const table of ['barns', 'animals', 'tasks', 'completions', 'members', 'invites', 'barn_billing', 'push_subscriptions']) {
      expect(sql).toContain(table)
    }
    expect(sql).toContain('animal-photos')
    expect(sql).toContain('public.is_member')
  })
})
