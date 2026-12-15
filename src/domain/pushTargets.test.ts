import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { pushTargets } from './pushTargets'

const phone = 'https://push.example/phone'
const other = 'https://push.example/susan'

describe('push targets', () => {
  it('sends one push per phone and skips the reporter even when that phone is saved under other accounts', () => {
    const subs = [
      { endpoint: phone, userId: 'janet', p256dh: 'a', auth: 'a' },
      { endpoint: phone, userId: 'john', p256dh: 'a', auth: 'a' },
      { endpoint: phone, userId: 'susan', p256dh: 'a', auth: 'a' },
      { endpoint: other, userId: 'susan', p256dh: 'b', auth: 'b' },
    ]
    expect(pushTargets(subs, { excludeUserId: 'janet' }).map((sub) => sub.endpoint)).toEqual([other])
    expect(pushTargets(subs).map((sub) => `${sub.userId}:${sub.endpoint}`)).toEqual([`janet:${phone}`, `susan:${other}`])
  })

  it('keeps a helper phone when the reporter has no row of their own', () => {
    const subs = [{ endpoint: other, userId: 'susan', p256dh: 'b', auth: 'b' }]
    expect(pushTargets(subs, { excludeUserId: 'janet' })).toEqual(subs)
  })

  it('is what the barn-wide senders use', () => {
    const low = readFileSync(new URL('../../supabase/functions/low-feed/index.ts', import.meta.url), 'utf8')
    const dispatch = readFileSync(new URL('../../supabase/functions/dispatch-alerts/index.ts', import.meta.url), 'utf8')
    const notify = readFileSync(new URL('../../supabase/functions/notify-barn/index.ts', import.meta.url), 'utf8')
    const push = readFileSync(new URL('../../supabase/migrations/20261202240000_push_subscriptions.sql', import.meta.url), 'utf8')
    expect(low).toContain('pushTargets')
    expect(low).toContain('excludeUserId: reporterUserId')
    expect(low).toContain('reporterDisplayName')
    expect(dispatch).toContain('pushTargets')
    expect(notify).toContain('excludeUserId: userId')
    expect(push).toContain('user_id = auth.uid()')
  })
})
