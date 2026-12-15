import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createLowFeedGate, lowFeedRequestBody } from '../domain/lowFeedDelivery'
import { runQuietSyncLocked, sendOnce } from './quietSyncLock'

describe('one low-feed report', () => {
  it('three overlapping quiet syncs call the function once and push once', async () => {
    const gate = createLowFeedGate()
    const now = new Date('2026-12-06T00:53:07.547Z')
    const outbox = [{ reportId: '4f1c2a10-6b3d-4e11-8a22-9c0d1e2f3a4b' }]
    let invokes = 0
    let pushes = 0
    const flush = () =>
      runQuietSyncLocked(async () => {
        const entry = outbox[0]
        if (!entry) return true
        const status = await sendOnce(entry.reportId, async () => {
          invokes += 1
          await new Promise((resolve) => setTimeout(resolve, 20))
          const decision = await gate.accept(entry.reportId, now)
          if (decision.push) pushes += 1
        })
        if (status === 'sent') outbox.shift()
        return true
      })
    await Promise.all([flush(), flush(), flush()])
    expect(invokes).toBe(1)
    expect(pushes).toBe(1)
    expect(outbox).toEqual([])
    expect(
      lowFeedRequestBody({
        reportId: '4f1c2a10-6b3d-4e11-8a22-9c0d1e2f3a4b',
        barnId: 'barn',
        kind: 'horse',
        picks: [{ horseId: 'charlie', lineId: null, label: 'Grain' }],
      }),
    ).toEqual({
      reportId: '4f1c2a10-6b3d-4e11-8a22-9c0d1e2f3a4b',
      barnId: 'barn',
      kind: 'horse',
      picks: [{ horseId: 'charlie', lineId: null, label: 'Grain' }],
    })
  })

  it('pushes the first of three racing claims, and stays quiet for the next report', async () => {
    const gate = createLowFeedGate()
    const now = new Date('2026-12-06T00:53:07.547Z')
    const raced = await Promise.all([
      gate.accept('report-a', now),
      gate.accept('report-a', new Date(now.getTime() + 18)),
      gate.accept('report-a', new Date(now.getTime() + 56)),
    ])
    expect(raced.filter((item) => item.push)).toHaveLength(1)
    const later = await gate.accept('report-b', new Date(now.getTime() + 1000))
    expect(later.push).toBe(false)
  })

  it('sends one low-feed call from the outbox and shares one sync lock', () => {
    const remote = readFileSync(new URL('./remote.ts', import.meta.url), 'utf8')
    const fn = readFileSync(new URL('../../supabase/functions/low-feed/index.ts', import.meta.url), 'utf8')
    const sql = readFileSync(new URL('../../supabase/migrations/20261206043000_low_feed_claim.sql', import.meta.url), 'utf8')
    expect(remote.match(/functions\.invoke\('low-feed'/g)).toHaveLength(1)
    expect(remote).toContain('runQuietSyncLocked')
    expect(remote).toContain('sendOnce')
    expect(remote).toContain('lowFeedRequestBody')
    expect(fn).toContain('publishReport')
    expect(fn).toContain('claim_low_feed_report')
    expect(fn).toContain("insertError?.code === '23505'")
    expect(fn).toContain('pushTargets')
    expect(sql).toContain('pg_advisory_xact_lock')
    expect(sql).not.toContain('grant execute')
    expect(sql).toContain('revoke all on function public.claim_low_feed_report')
  })
})
