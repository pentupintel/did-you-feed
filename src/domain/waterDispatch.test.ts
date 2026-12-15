import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DISPATCH_ATTEMPT_CAP, DISPATCH_LEASE_MS } from './dispatchLease'
import { WATER_FOLLOWUPS, WATER_REMINDER_MS, waterPromptStillDismissed, waterPushRecipients, waterPushTag } from './water'
import { planWaterFollowup, settleWaterPush, waterClaimAllowed, waterClockStep, WATER_EARLY_MS, type WaterDispatchRow } from './waterDispatch'

const barn = 'barn'
const janet = 'janet'
const john = 'john'
const johnPhone = 'https://push.example/john'
const janetPhone = 'https://push.example/janet'

function row(partial: Partial<WaterDispatchRow> = {}): WaterDispatchRow {
  return {
    step: 1,
    sentAt: null,
    dueAt: '2026-12-06T16:15:00.000Z',
    attempts: 0,
    claimedAt: null,
    ...partial,
  }
}

describe('water follow-ups follow the clock', () => {
  it('reaches step 4 about an hour later and notifies the rest of the barn when the starter has no phone', () => {
    const started = new Date('2026-12-06T16:00:00.000Z')
    const subs = [{ barnId: barn, userId: john, endpoint: johnPhone, p256dh: 'b', auth: 'b' }]
    const before = planWaterFollowup(row({ dueAt: new Date(started.getTime() + WATER_REMINDER_MS).toISOString() }), started, subs, {
      barnId: barn,
      userId: janet,
    })
    expect(before.action).toBe('wait')

    const due = new Date(started.getTime() + WATER_REMINDER_MS)
    const first = planWaterFollowup(row({ dueAt: due.toISOString() }), due, subs, { barnId: barn, userId: janet })
    expect(first.action).toBe('commit-then-send')
    expect(first.step).toBe(1)
    expect(first.resetAttempts).toBe(true)
    expect(waterPushRecipients(subs, { barnId: barn, userId: janet, step: 1 })).toEqual([])

    const sent: WaterDispatchRow = {
      step: first.step,
      sentAt: first.sentAt,
      dueAt: first.dueAt,
      attempts: 0,
      claimedAt: null,
    }
    const hour = new Date(started.getTime() + 60 * 60 * 1000)
    const fourth = planWaterFollowup(sent, hour, subs, { barnId: barn, userId: janet })
    expect(fourth.action).toBe('commit-then-send')
    expect(fourth.step).toBe(4)
    expect(waterPushRecipients(subs, { barnId: barn, userId: janet, step: fourth.step }).map((sub) => sub.endpoint)).toEqual([
      johnPhone,
    ])
    expect(waterClockStep(1, 3)).toBe(4)
    expect(waterClockStep(4, 1)).toBe(4)
  })

  it('catches a capped step-1 row up to step 4 when that push went out more than an hour ago', () => {
    const sentAt = new Date('2026-12-06T16:00:00.000Z')
    const now = new Date(sentAt.getTime() + 60 * 60 * 1000 + 5_000)
    const plan = planWaterFollowup(
      row({ step: 1, sentAt: sentAt.toISOString(), dueAt: sentAt.toISOString(), attempts: DISPATCH_ATTEMPT_CAP }),
      now,
      [{ barnId: barn, userId: john, endpoint: johnPhone, p256dh: 'b', auth: 'b' }],
      { barnId: barn, userId: janet },
    )
    expect(plan.action).toBe('commit-then-send')
    expect(plan.step).toBe(4)
    expect(plan.expectedSentAt).toBe(sentAt.toISOString())
    expect(plan.resetAttempts).toBe(true)
  })

  it('retries a transient push and lets the cap move the clock instead of freezing it', () => {
    const now = new Date('2026-12-06T16:15:00.000Z')
    const subs = [{ barnId: barn, userId: janet, endpoint: janetPhone, p256dh: 'a', auth: 'a' }]
    const first = planWaterFollowup(row({ dueAt: now.toISOString(), attempts: 0 }), now, subs, { barnId: barn, userId: janet })
    expect(first.action).toBe('send-then-settle')
    expect(settleWaterPush({ delivered: 0, failures: ['transient'], attempts: 0 })).toEqual({ commit: false, attempts: 1 })
    expect(settleWaterPush({ delivered: 0, failures: ['permanent'], attempts: 3 })).toEqual({ commit: true, attempts: 0 })
    expect(settleWaterPush({ delivered: 0, failures: [], attempts: 4 })).toEqual({ commit: true, attempts: 0 })
    expect(settleWaterPush({ delivered: 1, failures: ['transient'], attempts: 2 })).toEqual({ commit: true, attempts: 0 })
    expect(settleWaterPush({ delivered: 0, failures: ['transient'], attempts: DISPATCH_ATTEMPT_CAP - 1 })).toEqual({
      commit: true,
      attempts: 0,
    })
    expect(
      planWaterFollowup(row({ dueAt: now.toISOString(), attempts: DISPATCH_ATTEMPT_CAP }), now, subs, {
        barnId: barn,
        userId: janet,
      }).action,
    ).toBe('wait')
    const later = new Date(now.getTime() + WATER_REMINDER_MS)
    const released = planWaterFollowup(
      row({ dueAt: now.toISOString(), attempts: DISPATCH_ATTEMPT_CAP }),
      later,
      subs,
      { barnId: barn, userId: janet },
    )
    expect(released.action).toBe('commit-then-send')
    expect(released.step).toBe(2)
    expect(released.resetAttempts).toBe(true)
  })

  it('does not send twice while a claim is live or after the row already moved', () => {
    const now = new Date('2026-12-06T16:15:00.000Z')
    const open = row({ dueAt: now.toISOString() })
    expect(waterClaimAllowed(open, null, now)).toBe(true)
    const claimed = { ...open, claimedAt: now.toISOString() }
    expect(waterClaimAllowed(claimed, null, new Date(now.getTime() + 1000))).toBe(false)
    const committed = { ...open, sentAt: now.toISOString(), claimedAt: now.toISOString() }
    expect(waterClaimAllowed(committed, null, new Date(now.getTime() + DISPATCH_LEASE_MS + 1000))).toBe(false)
    const subs = [{ barnId: barn, userId: john, endpoint: johnPhone, p256dh: 'b', auth: 'b' }]
    expect(planWaterFollowup(claimed, new Date(now.getTime() + 1000), subs, { barnId: barn, userId: janet }).action).toBe('wait')
    expect(
      planWaterFollowup(
        { ...committed, step: 1, dueAt: new Date(now.getTime() + WATER_REMINDER_MS).toISOString(), attempts: 0, claimedAt: null },
        new Date(now.getTime() + 60_000),
        subs,
        { barnId: barn, userId: janet },
      ).action,
    ).toBe('wait')
  })

  it('leaves the follow-up wording alone and drops the delivery gate in dispatch', () => {
    expect([...WATER_FOLLOWUPS]).toEqual([
      'Is the water still running?',
      'Did you turn the water off??',
      'Is the water STILL on?!',
      'The trough is overflowing! Go turn the water off! 🌊',
    ])
    const dispatch = readFileSync(new URL('../../supabase/functions/dispatch-alerts/index.ts', import.meta.url), 'utf8')
    const waterSend = dispatch.slice(dispatch.indexOf('waterDue.slice'), dispatch.indexOf('let nudgeRows'))
    expect(dispatch).toContain('planWaterFollowup')
    expect(waterSend).toContain('settleWaterPush')
    expect(waterSend).toContain('push_attempts: 0')
    expect(waterSend).not.toContain('if (count < 1) return')
    expect(waterSend).not.toContain('push_attempts: attempts + 1')
    expect(dispatch).toContain('waterPushRecipients')
    expect(dispatch).toContain('waterPushTag')
    expect(dispatch).toContain('startedAt: row.created_at')
    expect(dispatch).toContain('status === 404 || status === 410')
    const sw = readFileSync(new URL('../../public/push-sw.js', import.meta.url), 'utf8')
    expect(sw).toContain('renotify: true')
    expect(sw).toContain('data.tag')
    expect(waterPushTag('rem-1', 2)).toBe('water:rem-1:step-2')
    expect(waterPromptStillDismissed(1, 1)).toBe(true)
    expect(waterPromptStillDismissed(1, 2)).toBe(false)
  })

  it('fires the next mark from water-on, even when the cron is a few hundred ms early', () => {
    const started = new Date('2026-12-06T19:53:53.300Z')
    const subs = [{ barnId: barn, userId: janet, endpoint: janetPhone, p256dh: 'a', auth: 'a' }]
    const mark = (n: number) => new Date(started.getTime() + n * WATER_REMINDER_MS)
    const first = planWaterFollowup(
      row({ startedAt: started.toISOString(), dueAt: mark(1).toISOString(), sentAt: null, step: 1 }),
      new Date(mark(1).getTime() - 300),
      subs,
      { barnId: barn, userId: janet },
    )
    expect(first.action).toBe('send-then-settle')
    expect(first.step).toBe(1)
    expect(first.dueAt).toBe(mark(2).toISOString())
    expect(new Date(mark(1).getTime() - 300).getTime() + WATER_EARLY_MS).toBeGreaterThanOrEqual(mark(1).getTime())

    const second = planWaterFollowup(
      row({
        startedAt: started.toISOString(),
        sentAt: first.sentAt,
        dueAt: first.dueAt,
        step: 1,
      }),
      new Date(mark(2).getTime() - 300),
      subs,
      { barnId: barn, userId: janet },
    )
    expect(second.action).toBe('commit-then-send')
    expect(second.step).toBe(2)
    expect(second.dueAt).toBe(mark(3).toISOString())

    const tooSoon = planWaterFollowup(
      row({
        startedAt: started.toISOString(),
        sentAt: second.sentAt,
        dueAt: second.dueAt,
        step: 2,
      }),
      new Date(mark(3).getTime() - 30_000),
      subs,
      { barnId: barn, userId: janet },
    )
    expect(tooSoon.action).toBe('wait')

    const hour = planWaterFollowup(
      row({
        startedAt: started.toISOString(),
        sentAt: second.sentAt,
        dueAt: second.dueAt,
        step: 2,
      }),
      mark(4),
      subs,
      { barnId: barn, userId: janet },
    )
    expect(hour.step).toBe(4)
    expect(hour.dueAt).toBe(mark(5).toISOString())
    expect(waterPushRecipients(subs, { barnId: barn, userId: janet, step: 4 }).map((sub) => sub.userId)).toEqual([janet])
  })
})
