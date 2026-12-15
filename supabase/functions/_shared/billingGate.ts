/** Same cutoff as src/domain/billing.ts TRIAL_END_UNIX. Jan 1 2027 00:00 America/New_York. */
const TRIAL_END_UNIX = 1798779600

export function billingFullAccess(input: {
  status: string | null | undefined
  hasRow: boolean
  enforce: boolean
}): boolean {
  if (input.status === 'trialing' || input.status === 'active') return true
  if (
    input.status === 'past_due' ||
    input.status === 'unpaid' ||
    input.status === 'canceled' ||
    input.status === 'incomplete'
  ) {
    return false
  }
  if (!input.hasRow && !input.enforce) return true
  if (!input.enforce && !input.status) return true
  return false
}

/** Phone alerts. Enforcement off only stops a canceled barn after the paid period. */
export function pushAlertsOpen(input: {
  deleted: boolean
  enforce: boolean
  hasRow: boolean
  status: string | null | undefined
  currentPeriodEnd: string | null
  now: Date
}): boolean {
  if (input.deleted) return false
  if (input.enforce) return billingFullAccess({ status: input.status, hasRow: input.hasRow, enforce: true })
  if (input.status === 'canceled') {
    const end = input.currentPeriodEnd ? new Date(input.currentPeriodEnd).getTime() : Number.NaN
    return Number.isFinite(end) && end > input.now.getTime()
  }
  if (!input.hasRow || !input.status) return input.now.getTime() < TRIAL_END_UNIX * 1000
  return true
}
