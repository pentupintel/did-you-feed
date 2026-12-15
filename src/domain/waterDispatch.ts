import { DISPATCH_ATTEMPT_CAP, DISPATCH_LEASE_MS, leaseActive } from './dispatchLease'
import { WATER_FOLLOWUP_CAP, WATER_REMINDER_MS, waterPushRecipients } from './water'

/** A cron a few hundred milliseconds early still counts as on time. Five minutes early does not. */
export const WATER_EARLY_MS = 5_000

export interface WaterDispatchRow {
  step: number
  sentAt: string | null
  dueAt: string
  attempts: number
  claimedAt: string | null
  /** When Water on started. Marks are start+15, +30, +45, then every 15. */
  startedAt?: string | null
}

export interface WaterDispatchPlan {
  action: 'wait' | 'commit-then-send' | 'send-then-settle'
  step: number
  /** Written when this attempt commits. */
  sentAt: string
  dueAt: string
  /** Compare-and-swap against the row we read. Null means sent_at is still null. */
  expectedSentAt: string | null
  resetAttempts: boolean
}

/** How many full 15-minute gaps have passed. The current gap does not count. */
export function waterPeriodsSince(fromIso: string, now: Date): number {
  const from = new Date(fromIso).getTime()
  if (!Number.isFinite(from)) return 0
  const elapsed = now.getTime() - from
  if (elapsed < WATER_REMINDER_MS) return 0
  return Math.floor(elapsed / WATER_REMINDER_MS)
}

/** Water on, or the mark implied by due_at when the start was not stored. */
export function waterStartMs(row: { startedAt?: string | null; dueAt: string; sentAt: string | null; step: number }): number {
  if (row.startedAt) {
    const started = Date.parse(row.startedAt)
    if (Number.isFinite(started)) return started
  }
  const due = Date.parse(row.dueAt)
  if (!Number.isFinite(due)) return Number.NaN
  const step = Math.min(WATER_FOLLOWUP_CAP, Math.max(1, Math.floor(row.step) || 1))
  const marksBeforeDue = row.sentAt ? step + 1 : step
  return due - marksBeforeDue * WATER_REMINDER_MS
}

/** Marks from the start that are due. A few seconds early still counts. */
export function waterPeriodsDue(startMs: number, now: Date, earlyMs = WATER_EARLY_MS): number {
  if (!Number.isFinite(startMs)) return 0
  const elapsed = now.getTime() + earlyMs - startMs
  if (elapsed < WATER_REMINDER_MS) return 0
  return Math.floor(elapsed / WATER_REMINDER_MS)
}

/** Period 1 is step 1. Period 4 and later stay on step 4. */
export function waterStepForPeriod(period: number): number {
  if (period < 1) return 1
  return Math.min(WATER_FOLLOWUP_CAP, period)
}

/** Periods already sent. due_at is the next mark after the last send. */
export function waterPeriodsCovered(
  startMs: number,
  row: { sentAt: string | null; dueAt: string; step: number },
): number {
  if (!row.sentAt) return 0
  const due = Date.parse(row.dueAt)
  const fallback = Math.max(1, Math.floor(row.step) || 1)
  if (!Number.isFinite(due) || !Number.isFinite(startMs)) return fallback
  const covered = Math.round((due - startMs) / WATER_REMINDER_MS) - 1
  return covered >= 1 ? covered : fallback
}

/** Step 1 plus one period is step 2. Step 4 stays on step 4 and is sent again each period. */
export function waterClockStep(step: number, periods: number): number {
  const start = Math.min(WATER_FOLLOWUP_CAP, Math.max(1, Math.floor(step) || 1))
  if (periods <= 0) return start
  return Math.min(WATER_FOLLOWUP_CAP, start + periods)
}

export function waterClaimAllowed(
  row: { sentAt: string | null; claimedAt: string | null },
  expectedSentAt: string | null,
  now: Date,
): boolean {
  if ((row.sentAt ?? null) !== (expectedSentAt ?? null)) return false
  if (leaseActive(row.claimedAt, now, DISPATCH_LEASE_MS)) return false
  return true
}

/**
 * The step follows the clock, not whether a phone accepted the push.
 * A missing sent_at is still the first send, and it waits until due_at.
 * Zero phones for that step commit the clock. A phone that can fail transiently
 * is sent first so those errors can retry without moving the step.
 */
export function planWaterFollowup<T extends { barnId: string; endpoint: string; userId?: string | null }>(
  row: WaterDispatchRow,
  now: Date,
  subs: T[],
  target: { barnId: string; userId: string },
): WaterDispatchPlan {
  const wait: WaterDispatchPlan = {
    action: 'wait',
    step: row.step,
    sentAt: row.sentAt ?? '',
    dueAt: row.dueAt,
    expectedSentAt: row.sentAt,
    resetAttempts: false,
  }
  if (!waterClaimAllowed(row, row.sentAt, now)) return wait

  const start = waterStartMs(row)
  const periods = waterPeriodsDue(start, now)
  if (!Number.isFinite(start) || periods < 1) return wait
  const step = waterStepForPeriod(periods)
  const nextDue = new Date(start + (periods + 1) * WATER_REMINDER_MS).toISOString()
  const commit = (expectedSentAt: string | null): WaterDispatchPlan => ({
    action: 'commit-then-send',
    step,
    sentAt: now.toISOString(),
    dueAt: nextDue,
    expectedSentAt,
    resetAttempts: true,
  })

  if (row.sentAt) {
    if (periods <= waterPeriodsCovered(start, row)) return wait
    return commit(row.sentAt)
  }

  const recipients = waterPushRecipients(subs, { barnId: target.barnId, userId: target.userId, step })
  if (recipients.length === 0) return commit(null)
  const waitingStep = Math.max(1, Math.floor(row.step) || 1)
  if (row.attempts >= DISPATCH_ATTEMPT_CAP && step <= waitingStep) return wait
  if (row.attempts >= DISPATCH_ATTEMPT_CAP) return commit(null)
  return {
    action: 'send-then-settle',
    step,
    sentAt: now.toISOString(),
    dueAt: nextDue,
    expectedSentAt: null,
    resetAttempts: true,
  }
}

export function settleWaterPush(input: {
  delivered: number
  failures: Array<'permanent' | 'transient'>
  attempts: number
  cap?: number
}): { commit: boolean; attempts: number } {
  const cap = input.cap ?? DISPATCH_ATTEMPT_CAP
  const transient = input.failures.some((failure) => failure === 'transient')
  const onlyPermanent = input.failures.length > 0 && input.failures.every((failure) => failure === 'permanent')
  if (input.delivered > 0 || input.failures.length === 0 || onlyPermanent || !transient) {
    return { commit: true, attempts: 0 }
  }
  const attempts = input.attempts + 1
  if (attempts >= cap) return { commit: true, attempts: 0 }
  return { commit: false, attempts }
}
