import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PUSH_OFF_LABEL, PUSH_OFF_NOTE, PUSH_ON_LABEL, pushOffTarget, pushToggleLabel } from './pushOff'

describe('turn notifications off on this phone', () => {
  it('switches the Profile button and only removes this device', () => {
    expect(pushToggleLabel(true)).toBe(PUSH_OFF_LABEL)
    expect(pushToggleLabel(false)).toBe(PUSH_ON_LABEL)
    const phone = pushOffTarget({ endpoint: 'https://push.example/caroline-iphone', userId: 'caroline' })
    expect(phone).toEqual({ endpoint: 'https://push.example/caroline-iphone', userId: 'caroline' })
    expect(pushOffTarget({ endpoint: '  ', userId: 'caroline' })).toBeNull()
    expect(pushOffTarget({ endpoint: phone?.endpoint, userId: '' })).toBeNull()
    expect(phone?.endpoint).not.toBe('https://push.example/caroline-mac')
  })

  it('unsubscribes this browser and deletes only that server row', () => {
    const access = readFileSync(new URL('../screens/Access.tsx', import.meta.url), 'utf8')
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    const panel = access.slice(access.indexOf('export function PushPanel'), access.indexOf('function urlBase64ToUint8Array'))
    expect(panel).toContain('pushToggleLabel')
    expect(panel).toContain('existing.unsubscribe()')
    expect(panel).toContain('dropPushSubscription')
    expect(panel).toContain('PUSH_OFF_NOTE')
    expect(panel).toContain('Turn on notifications')
    const drop = remote.slice(remote.indexOf('export async function dropPushSubscription'), remote.indexOf('function deviceLabel'))
    expect(drop).toContain('pushOffTarget')
    expect(drop).toContain(".from('push_subscriptions')")
    expect(drop).toContain(".eq('endpoint', target.endpoint)")
    expect(drop).toContain(".eq('user_id', target.userId)")
    const signOut = remote.slice(remote.indexOf('export async function signOut'), remote.indexOf('let linking'))
    expect(signOut).not.toContain('push_subscriptions')
    expect(readFileSync(new URL('../screens/Profile.tsx', import.meta.url), 'utf8')).toContain('<BackButton')
  })
})
