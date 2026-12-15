import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DISPATCH_LEASE_MS, afterPush, decideClaim, tryClaim, type LeaseRow } from './dispatchLease'

const fresh = (): LeaseRow => ({ sentAt: null, claimedAt: null, attempts: 0 })

describe('dispatch lease', () => {
  it('keeps a timed-out push retryable and blocks a second run until the lease ends', () => {
    const now = new Date('2026-12-06T01:30:02.000Z')
    const claimed = tryClaim(fresh(), null, now)
    expect(claimed?.sentAt).toBeNull()
    expect(decideClaim(claimed!, new Date(now.getTime() + 30_000))).toBe('leased')
    expect(tryClaim(claimed!, null, new Date(now.getTime() + 30_000))).toBeNull()
    const nextRun = new Date(now.getTime() + DISPATCH_LEASE_MS + 1000)
    expect(decideClaim(claimed!, nextRun)).toBe('claim')
    expect(claimed!.sentAt).toBeNull()
    expect(DISPATCH_LEASE_MS).toBeLessThan(5 * 60 * 1000)
  })

  it('marks the row sent only after a push is accepted', () => {
    const now = new Date('2026-12-06T01:30:02.000Z')
    const claimed = tryClaim(fresh(), null, now)!
    expect(afterPush(claimed, 0, now).sentAt).toBeNull()
    const sent = afterPush(claimed, 1, now)
    expect(sent.sentAt).toBe(now.toISOString())
    expect(decideClaim(sent, new Date(now.getTime() + DISPATCH_LEASE_MS + 1000))).toBe('sent')
  })

  it('does not let two overlapping runs both claim the same row', () => {
    const now = new Date('2026-12-06T01:30:00.000Z')
    const start = fresh()
    const first = tryClaim(start, start.claimedAt, now)
    const second = tryClaim(first!, start.claimedAt, new Date(now.getTime() + 1000))
    expect(first).not.toBeNull()
    expect(second).toBeNull()
    const done = afterPush(first!, 1, now)
    expect(tryClaim(done, done.claimedAt, new Date(now.getTime() + 10_000))).toBeNull()
  })

  it('asks the cron job for a 30 second timeout and leaves the five-minute schedule alone', () => {
    const ops = readFileSync(new URL('../../supabase/ops/20261206_cron_dispatch_alerts.sql', import.meta.url), 'utf8')
    const schedule = readFileSync(new URL('../../supabase/schedule-alerts.sql', import.meta.url), 'utf8')
    const dispatch = readFileSync(new URL('../../supabase/functions/dispatch-alerts/index.ts', import.meta.url), 'utf8')
    expect(schedule).toContain("'*/5 * * * *'")
    expect(ops).toContain('timeout_milliseconds := 30000')
    expect(ops).toContain('cron.job')
    expect(ops).not.toContain("'* * * * *'")
    expect(ops).not.toContain('*/1 * * * *')
    expect(dispatch).toContain('Promise.allSettled')
    expect(dispatch).toContain('claimed_at')
    expect(dispatch).toContain('DISPATCH_LEASE_MS')
  })
})
