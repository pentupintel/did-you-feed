import { TRIAL_END_UNIX } from './billing'
import type { BillingCardPhase } from './billing'

/** Jan 1 2027 00:00 America/New_York, used when the barn has no billing end of its own. */
export const DEFAULT_TRIAL_END_MS = TRIAL_END_UNIX * 1000

/**
 * Paused means the free month is over and nobody is paying.
 * The switch defaults off, so nothing changes until it is turned on.
 * A trialing or active subscription is never paused.
 */
export function barnIsPaused(input: {
  enabled: boolean
  now: Date
  phase?: BillingCardPhase
  hasRow: boolean
  status: string | null | undefined
  currentPeriodEnd: string | null
}): boolean {
  if (!input.enabled) return false
  if (input.phase && input.phase !== 'ready') return false
  if (input.status === 'active' || input.status === 'trialing') return false
  const end = trialBoundary(input.hasRow, input.currentPeriodEnd)
  return input.now.getTime() >= end
}

function trialBoundary(hasRow: boolean, currentPeriodEnd: string | null): number {
  if (hasRow && currentPeriodEnd) {
    const parsed = Date.parse(currentPeriodEnd)
    if (Number.isFinite(parsed)) return parsed
  }
  return DEFAULT_TRIAL_END_MS
}

/** Env wins when it is explicitly true or false. Otherwise the database switch is used. */
export function barnPauseEnabled(envValue: string | undefined | null, databaseValue: boolean | null): boolean {
  if (envValue === 'true') return true
  if (envValue === 'false') return false
  return databaseValue === true
}
