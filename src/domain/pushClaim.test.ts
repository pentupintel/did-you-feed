import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { PUSH_CLAIM_FAILURE, pushClaimError } from '../data/remote'
import { pushTargets } from './pushTargets'

describe('claim a phone for the signed-in person', () => {
  it('hides the database error and keeps the detail in the console', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const raw = 'new row violates row-level security policy (USING expression) for table "push_subscriptions"'
    const result = pushClaimError({ message: raw, code: '42501' })
    expect(result).toEqual({ ok: false, missing: false, message: PUSH_CLAIM_FAILURE })
    expect(result.ok === false && result.message).not.toContain('row-level')
    expect(spy).toHaveBeenCalledWith('claim_push_subscription', { message: raw, code: '42501' })
    spy.mockRestore()
  })

  it('claims through the function, and sign-in reclaims an existing subscription', () => {
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    const barn = readFileSync(new URL('../state/BarnContext.tsx', import.meta.url), 'utf8')
    const save = remote.slice(remote.indexOf('export async function savePushSubscription'))
    expect(save).toContain("rpc('claim_push_subscription'")
    expect(save.slice(0, save.indexOf('export async function reclaimPushSubscription'))).not.toContain(".from('push_subscriptions')")
    expect(remote).toContain('export async function reclaimPushSubscription')
    const signOut = remote.slice(remote.indexOf('export async function signOut'), remote.indexOf('let linking'))
    expect(signOut).not.toContain('push_subscriptions')
    expect(barn).toContain('reclaimPushSubscription()')
  })

  it('moves the endpoint to the signed-in user and keeps the old row policy', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261206090000_claim_push_subscription.sql', import.meta.url), 'utf8')
    const policy = readFileSync(new URL('../../supabase/migrations/20261202240000_push_subscriptions.sql', import.meta.url), 'utf8')
    expect(sql).toContain('security definer')
    expect(sql).toContain('set search_path = public')
    expect(sql).toContain('auth.uid()')
    expect(sql).toContain('delete from public.push_subscriptions')
    expect(sql).toContain('on conflict (endpoint)')
    expect(sql).toContain('user_id = excluded.user_id')
    expect(sql).toContain('grant execute on function public.claim_push_subscription(text, text, text, uuid, text) to authenticated')
    expect(sql).toContain('revoke all on function public.claim_push_subscription(text, text, text, uuid, text) from public')
    expect(sql).toContain('revoke all on function public.claim_push_subscription(text, text, text, uuid, text) from anon')
    expect(policy).toContain('user_id = auth.uid()')
  })

  it('still sends one notice per endpoint after the phone has a single owner', () => {
    const phone = 'https://push.example/caroline-iphone'
    const subs = [
      { endpoint: phone, userId: 'john', p256dh: 'a', auth: 'a' },
      { endpoint: phone, userId: 'john', p256dh: 'a', auth: 'a' },
    ]
    expect(pushTargets(subs).map((sub) => sub.endpoint)).toEqual([phone])
    expect(pushTargets(subs, { excludeUserId: 'john' })).toEqual([])
    const low = readFileSync(new URL('../../supabase/functions/low-feed/index.ts', import.meta.url), 'utf8')
    const notify = readFileSync(new URL('../../supabase/functions/notify-barn/index.ts', import.meta.url), 'utf8')
    const dispatch = readFileSync(new URL('../../supabase/functions/dispatch-alerts/index.ts', import.meta.url), 'utf8')
    expect(low).toContain('pushTargets')
    expect(notify).toContain('pushTargets')
    expect(dispatch).toContain('pushTargets')
  })
})
