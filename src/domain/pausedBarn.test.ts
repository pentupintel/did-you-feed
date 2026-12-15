import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { TRIAL_END_UNIX } from './billing'
import { trialClock } from './trialNotice'
import { barnIsPaused, barnPauseEnabled } from './pausedBarn'

const jan1 = new Date(TRIAL_END_UNIX * 1000)
const before = new Date(TRIAL_END_UNIX * 1000 - 60_000)
const unpaid = { hasRow: false, status: null, currentPeriodEnd: null, phase: 'ready' as const }

describe('paused barn', () => {
  it('stays off until the switch is on', () => {
    expect(barnPauseEnabled(undefined, null)).toBe(false)
    expect(barnPauseEnabled('false', true)).toBe(false)
    expect(barnPauseEnabled('true', false)).toBe(true)
    expect(barnPauseEnabled(undefined, true)).toBe(true)
    expect(barnIsPaused({ enabled: false, now: jan1, ...unpaid })).toBe(false)
  })

  it('pauses after the default trial and never pauses a paying barn', () => {
    expect(barnIsPaused({ enabled: true, now: before, ...unpaid })).toBe(false)
    expect(barnIsPaused({ enabled: true, now: jan1, ...unpaid })).toBe(true)
    expect(
      barnIsPaused({
        enabled: true,
        now: jan1,
        phase: 'ready',
        hasRow: true,
        status: 'active',
        currentPeriodEnd: '2027-02-01T00:00:00.000Z',
      }),
    ).toBe(false)
    expect(
      barnIsPaused({
        enabled: true,
        now: jan1,
        phase: 'ready',
        hasRow: true,
        status: 'trialing',
        currentPeriodEnd: '2027-02-01T00:00:00.000Z',
      }),
    ).toBe(false)
  })

  it('uses the barn billing end when one is set', () => {
    const end = '2026-06-01T04:00:00.000Z'
    expect(
      barnIsPaused({
        enabled: true,
        now: new Date('2026-05-31T12:00:00.000Z'),
        phase: 'ready',
        hasRow: true,
        status: 'canceled',
        currentPeriodEnd: end,
      }),
    ).toBe(false)
    expect(
      barnIsPaused({
        enabled: true,
        now: new Date('2026-06-02T12:00:00.000Z'),
        phase: 'ready',
        hasRow: true,
        status: 'canceled',
        currentPeriodEnd: end,
      }),
    ).toBe(true)
  })

  it('does not pause while billing is still loading', () => {
    expect(barnIsPaused({ enabled: true, now: jan1, ...unpaid, phase: 'loading' })).toBe(false)
  })

  it('hands the free-month banner to the paused screen at the trial end', () => {
    const clock = trialClock({ now: jan1, hasRow: false, status: null, currentPeriodEnd: null })
    expect(clock.banner).toBe(false)
    expect(clock.popup).toBe(false)
    expect(barnIsPaused({ enabled: true, now: jan1, ...unpaid })).toBe(true)
  })
})

describe('paused screens and the write block', () => {
  const screen = readFileSync(new URL('../screens/PausedBarn.tsx', import.meta.url), 'utf8')
  const sql = readFileSync(new URL('../../supabase/migrations/20261205040000_barn_pause.sql', import.meta.url), 'utf8')

  it('shows the owner a subscribe screen and the family a message with no pay button', () => {
    expect(screen).toContain('Your free month has ended.')
    expect(screen).toContain('Add a card to keep your barn going. Your horses and history are saved.')
    expect(screen).toContain('This barn is paused.')
    expect(screen).toContain('Ask the barn owner to subscribe to keep using Did You Feed?')
    expect(screen).toContain('hello@didyoufeed.com')
    const family = screen.slice(screen.indexOf('if (!owner)'), screen.indexOf('Your free month has ended.'))
    expect(family).not.toContain('Subscribe')
    expect(family).toContain('Sign out')
  })

  it('blocks writes only while the switch is on and the barn is paused', () => {
    expect(sql).toContain('barn_pause boolean not null default false')
    expect(sql).toContain('This barn is paused')
    expect(sql).toContain('public.barn_is_paused')
    expect(sql).toContain("st in ('active', 'trialing')")
    expect(sql).toContain('2027-01-01 00:00:00 America/New_York')
    expect(sql).not.toMatch(/delete from public\.(tasks|animals|completions)/i)
  })
})
