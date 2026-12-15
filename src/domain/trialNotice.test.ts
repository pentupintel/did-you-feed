import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { TRIAL_END_UNIX } from './billing'
import { resolveTrialEnd, trialClock, trialDismissedToday, trialEndLabel, trialPushKind } from './trialNotice'

const jan1 = TRIAL_END_UNIX * 1000

describe('free month warning', () => {
  it('uses the billing trial end when the barn has one', () => {
    const end = resolveTrialEnd({
      now: new Date('2026-12-20T12:00:00Z'),
      hasRow: true,
      status: 'trialing',
      currentPeriodEnd: '2027-02-01T05:00:00.000Z',
    })
    expect(end).toBe(Date.parse('2027-02-01T05:00:00.000Z'))
  })

  it('warns the owner for the last 7 days, and pops up for the last 2', () => {
    const early = trialClock({
      now: new Date(jan1 - 8 * 24 * 60 * 60 * 1000),
      hasRow: false,
      status: null,
      currentPeriodEnd: null,
    })
    expect(early.banner).toBe(false)
    const week = trialClock({
      now: new Date(jan1 - 6 * 24 * 60 * 60 * 1000),
      hasRow: false,
      status: null,
      currentPeriodEnd: null,
    })
    expect(week.banner).toBe(true)
    expect(week.popup).toBe(false)
    expect(week.label).toBe('Jan 1')
    const soon = trialClock({
      now: new Date(jan1 - 1 * 24 * 60 * 60 * 1000),
      hasRow: false,
      status: null,
      currentPeriodEnd: null,
    })
    expect(soon.popup).toBe(true)
    expect(trialEndLabel(jan1)).toBe('Jan 1')
  })

  it('stays quiet once the barn is paying, and after the trial', () => {
    expect(
      resolveTrialEnd({
        now: new Date('2026-12-28T12:00:00Z'),
        hasRow: true,
        status: 'active',
        currentPeriodEnd: '2027-02-01T00:00:00Z',
      }),
    ).toBeNull()
    expect(
      trialClock({
        now: new Date('2027-01-02T12:00:00Z'),
        hasRow: false,
        status: null,
        currentPeriodEnd: null,
      }).banner,
    ).toBe(false)
  })

  it('dismisses the pop-up once per day', () => {
    expect(trialDismissedToday('2026-12-30', '2026-12-30')).toBe(true)
    expect(trialDismissedToday('2026-12-30', '2026-12-31')).toBe(false)
  })

  it('shows the in-app reminder only in the last week before January 1', () => {
    const open = { hasRow: false, status: null, currentPeriodEnd: null }
    const dec24 = trialClock({ ...open, now: new Date('2026-12-24T17:00:00.000Z') })
    expect(dec24.banner).toBe(false)
    expect(dec24.popup).toBe(false)
    const dec25 = trialClock({ ...open, now: new Date('2026-12-25T17:00:00.000Z') })
    expect(dec25.banner).toBe(true)
    expect(dec25.popup).toBe(false)
    expect(dec25.label).toBe('Jan 1')
    const dec30 = trialClock({ ...open, now: new Date('2026-12-30T17:00:00.000Z') })
    expect(dec30.banner).toBe(true)
    expect(dec30.popup).toBe(true)
    const jan = trialClock({ ...open, now: new Date('2027-01-01T05:00:00.000Z') })
    expect(jan.banner).toBe(false)
    expect(jan.popup).toBe(false)
    const paid = trialClock({
      now: new Date('2026-12-30T17:00:00.000Z'),
      hasRow: true,
      status: 'active',
      currentPeriodEnd: '2027-02-01T05:00:00.000Z',
    })
    expect(paid.banner).toBe(false)
    expect(paid.popup).toBe(false)
    expect(
      trialClock({
        now: new Date('2026-12-30T17:00:00.000Z'),
        hasRow: true,
        status: 'canceled',
        currentPeriodEnd: '2026-12-01T05:00:00.000Z',
      }).banner,
    ).toBe(false)
  })

  it('keeps the ending notice off the paused screen and off the free-month signup card', () => {
    const ui = readFileSync(new URL('../ui/billing.tsx', import.meta.url), 'utf8')
    const notice = ui.slice(ui.indexOf('export function TrialNotice'), ui.indexOf('export function BillingButton'))
    const offer = ui.slice(ui.indexOf('export function FreeMonthOffer'), ui.indexOf('export function TrialNotice'))
    expect(notice).not.toContain('trialEndForSignup')
    expect(notice).toContain('Your free month ends')
    expect(notice).toContain('The free month for this barn ends')
    expect(notice).toContain("'Subscribe'")
    expect(notice).toContain('Not today')
    expect(notice).toContain('<BackButton')
    expect(notice).toContain('clock.popup')
    expect(offer).toContain('if (trial && !fixing) return null')
    const today = readFileSync(new URL('../screens/Today.tsx', import.meta.url), 'utf8')
    expect(today).toContain('<TrialNotice')
    expect(today).not.toContain('FreeMonthOffer')
    expect(readFileSync(new URL('../screens/PausedBarn.tsx', import.meta.url), 'utf8')).not.toContain('TrialNotice')
  })

  it('plans a push 7 days and 1 day out, and does not send it from the app', () => {
    expect(trialPushKind(new Date(jan1 - 6.5 * 24 * 60 * 60 * 1000), jan1)).toBe('week')
    expect(trialPushKind(new Date(jan1 - 12 * 60 * 60 * 1000), jan1)).toBe('day')
    expect(trialPushKind(new Date(jan1 - 3 * 24 * 60 * 60 * 1000), jan1)).toBeNull()
  })
})
