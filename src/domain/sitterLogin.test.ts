import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { canEditBarnContent, canManageBarn } from './memberAccess'
import { entryScreen } from './gate'
import { chooseBarnLink } from '../data/linkBarn'
import { endOfBarnDay, endedSitterKeys, sittingEndedMessage, sittingOpen, sitterUntilLabel } from './sitterLogin'

describe('sitter logins', () => {
  it('ends access at the end of the chosen day in the barn timezone', () => {
    const ends = endOfBarnDay('2026-12-13', 'America/New_York')
    expect(ends).toBe('2026-12-14T04:59:59.999Z')
    expect(sittingOpen(ends, new Date('2026-12-14T04:59:59.000Z'))).toBe(true)
    expect(sittingOpen(ends, new Date('2026-12-14T05:00:00.000Z'))).toBe(false)
    expect(sittingOpen(null, new Date('2026-12-14T05:00:00.000Z'))).toBe(true)
    expect(sitterUntilLabel(ends, 'America/New_York')).toBe('until December 13, 2026')
  })

  it('lets a sitter check off chores and keeps owner settings away from them', () => {
    expect(canEditBarnContent('sitter')).toBe(true)
    expect(canManageBarn('sitter')).toBe(false)
    expect(entryScreen({ route: 'app', signedIn: true, onboarded: true, barnId: 'barn', role: 'sitter' })).toBe('app')
  })

  it('does not open the barn for a sitter whose end date has passed', () => {
    const endedAt = '2026-12-14T04:59:59.999Z'
    expect(
      chooseBarnLink({
        members: [{ barn_id: 'manor', role: 'sitter', name: 'Susan', removed_at: null, ends_at: endedAt }],
        ownedBarnId: null,
        localBarnId: null,
        now: new Date('2026-12-14T05:00:00.000Z'),
      }),
    ).toEqual({ kind: 'sitting-ended', barnId: 'manor', endedAt })
    expect(
      chooseBarnLink({
        members: [{ barn_id: 'manor', role: 'sitter', name: 'Susan', removed_at: null, ends_at: endedAt }],
        ownedBarnId: null,
        localBarnId: null,
        now: new Date('2026-12-13T15:00:00.000Z'),
      }).kind,
    ).toBe('attach')
    expect(sittingEndedMessage('Manor Woods', 'December 13, 2026')).toBe(
      'Your sitting access for Manor Woods ended on December 13, 2026. Ask the owner if you need more time.',
    )
  })

  it('drops only an ended sitter from that barn\'s notifications', () => {
    const keys = endedSitterKeys(
      [
        { barn_id: 'manor', user_id: 'susan', role: 'sitter', removed_at: null, ends_at: '2026-12-14T04:59:59.999Z' },
        { barn_id: 'manor', user_id: 'janet', role: 'owner', removed_at: null, ends_at: null },
        { barn_id: 'manor', user_id: 'sam', role: 'sitter', removed_at: null, ends_at: '2026-12-20T04:59:59.999Z' },
      ],
      new Date('2026-12-15T12:00:00.000Z'),
    )
    expect([...keys]).toEqual(['manor:susan'])
    const dispatch = readFileSync(new URL('../../supabase/functions/dispatch-alerts/index.ts', import.meta.url), 'utf8')
    expect(dispatch).toContain('endedSitterKeys')
    const sql = readFileSync(new URL('../../supabase/migrations/20261207010000_sitter_logins.sql', import.meta.url), 'utf8')
    expect(sql).toContain("role in ('owner', 'helper', 'sitter')")
    expect(sql).toContain('m.ends_at is null or m.ends_at > now()')
    expect(sql).toContain('my_ended_sitting')
    expect(sql).toContain('Do not re-run 20261205180000_water_troughs.sql')
    const screen = readFileSync(new URL('../screens/SittingEnded.tsx', import.meta.url), 'utf8')
    expect(screen).toContain('sittingEndedMessage')
    expect(screen).toContain('<BackButton')
    expect(readFileSync(new URL('../screens/SitterView.tsx', import.meta.url), 'utf8')).toContain(
      'TODO: Delete the #/sitter route after the last sitter link expires.',
    )
  })
})