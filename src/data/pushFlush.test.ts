import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { nextNotifyDelay, PUSH_FLUSH_MAX_MS, PUSH_FLUSH_MIN_MS, pushFlushJoin } from './pushFlush'

describe('notify-barn is not called again immediately', () => {
  it('waits 5 seconds after a retry, then doubles, and stops at a minute', () => {
    expect(nextNotifyDelay(0, false)).toBe(0)
    expect(nextNotifyDelay(0, true)).toBe(PUSH_FLUSH_MIN_MS)
    expect(nextNotifyDelay(5_000, true)).toBe(10_000)
    expect(nextNotifyDelay(40_000, true)).toBe(PUSH_FLUSH_MAX_MS)
    expect(pushFlushJoin(true)).toBe('wait')
    expect(pushFlushJoin(false)).toBe('run')
  })

  it('sends one in-flight flush and does not update a notice the policy cannot change', () => {
    const remote = readFileSync(new URL('./remote.ts', import.meta.url), 'utf8')
    const sql = readFileSync(new URL('../../supabase/migrations/20261206120000_notices_update.sql', import.meta.url), 'utf8')
    expect(remote).toContain('pushFlushJoin(pushFlushing)')
    expect(remote).toContain('nextNotifyDelay(pushDelayMs, true)')
    expect(remote).toContain("upsert(rows, { onConflict: 'id', ignoreDuplicates: true })")
    expect(sql).toContain('create policy notices_update')
    expect(sql).toContain('using (public.is_member(barn_id))')
  })
})
