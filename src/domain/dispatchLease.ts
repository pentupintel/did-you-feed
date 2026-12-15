/** Shorter than the five-minute cron, so the next run retries a push that never landed. */
export const DISPATCH_LEASE_MS = 4 * 60 * 1000
export const DISPATCH_ATTEMPT_CAP = 8
export const DISPATCH_BATCH = 12

export interface LeaseRow {
  sentAt: string | null
  claimedAt: string | null
  attempts: number
}

export function leaseActive(claimedAt: string | null, now: Date, leaseMs = DISPATCH_LEASE_MS): boolean {
  if (!claimedAt) return false
  const claimed = new Date(claimedAt).getTime()
  if (!Number.isFinite(claimed)) return false
  return now.getTime() - claimed < leaseMs
}

/** A row that is already sent, or held by a live lease, must not be pushed again. */
export function decideClaim(row: LeaseRow, now: Date): 'sent' | 'leased' | 'give-up' | 'claim' {
  if (row.sentAt) return 'sent'
  if (row.attempts >= DISPATCH_ATTEMPT_CAP) return 'give-up'
  if (leaseActive(row.claimedAt, now)) return 'leased'
  return 'claim'
}

export function afterClaim(row: LeaseRow, now: Date): LeaseRow {
  return { ...row, claimedAt: now.toISOString(), attempts: row.attempts + 1 }
}

/** sentAt is written only when at least one push was accepted. A miss keeps the lease. */
export function afterPush(row: LeaseRow, delivered: number, now: Date): LeaseRow {
  if (delivered > 0) return { ...row, sentAt: now.toISOString() }
  return row
}

/**
 * Compare-and-swap. The caller passes the claimedAt it read.
 * A second run that still has the old value loses once the first claim is stored.
 */
export function tryClaim(row: LeaseRow, expectedClaimedAt: string | null, now: Date): LeaseRow | null {
  if ((row.claimedAt ?? null) !== expectedClaimedAt) return null
  if (decideClaim(row, now) !== 'claim') return null
  return afterClaim(row, now)
}
