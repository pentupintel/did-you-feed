import { TRIAL_END_UNIX } from './billing'

const DAY = 24 * 60 * 60 * 1000

export interface TrialClock {
  /** Milliseconds until the free month ends. Null when there is nothing to warn about. */
  endsAt: number | null
  banner: boolean
  popup: boolean
  label: string
}

/**
 * The barn's trial end when billing has one. Otherwise December sign-ups end Jan 1, 2027.
 * A paid or canceled row is not a free month.
 */
export function resolveTrialEnd(input: {
  now: Date
  hasRow: boolean
  status: string | null | undefined
  currentPeriodEnd: string | null
}): number | null {
  if (input.hasRow && input.status && input.status !== 'trialing') return null
  if (input.hasRow && input.status === 'trialing' && input.currentPeriodEnd) {
    const parsed = Date.parse(input.currentPeriodEnd)
    if (Number.isFinite(parsed)) return parsed
  }
  if (input.now.getTime() >= TRIAL_END_UNIX * 1000) return null
  return TRIAL_END_UNIX * 1000
}

export function trialEndLabel(endsAt: number): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'America/New_York',
  }).format(new Date(endsAt))
}

export function trialClock(input: {
  now: Date
  hasRow: boolean
  status: string | null | undefined
  currentPeriodEnd: string | null
}): TrialClock {
  const endsAt = resolveTrialEnd(input)
  if (endsAt == null) return { endsAt: null, banner: false, popup: false, label: '' }
  const left = endsAt - input.now.getTime()
  return {
    endsAt,
    banner: left > 0 && left <= 7 * DAY,
    popup: left > 0 && left <= 2 * DAY,
    label: trialEndLabel(endsAt),
  }
}

export function trialDismissedToday(stored: string | null, today: string): boolean {
  return stored === today
}

/** 7 days before, and 1 day before. Not wired to the cron. */
export function trialPushKind(now: Date, endsAt: number): 'week' | 'day' | null {
  const left = endsAt - now.getTime()
  if (left <= 7 * DAY && left > 6 * DAY) return 'week'
  if (left <= 1 * DAY && left > 0) return 'day'
  return null
}

export function trialPushBody(kind: 'week' | 'day', label: string): string {
  if (kind === 'week') return `Your free month ends ${label}. Add a card to keep your barn going.`
  return `Your free month ends tomorrow (${label}). Add a card to keep your barn going.`
}
