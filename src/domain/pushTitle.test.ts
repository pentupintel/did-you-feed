import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PUSH_TITLE_FALLBACK, PUSH_TITLE_MAX, pushNotificationTitle } from './pushTitle'

describe('push notification titles', () => {
  it('uses the barn name, and Did You Feed? when the name is blank', () => {
    expect(pushNotificationTitle('  Manor Woods  ')).toBe('Manor Woods')
    expect(pushNotificationTitle('')).toBe(PUSH_TITLE_FALLBACK)
    expect(pushNotificationTitle('   ')).toBe(PUSH_TITLE_FALLBACK)
    expect(pushNotificationTitle(null)).toBe(PUSH_TITLE_FALLBACK)
    expect(pushNotificationTitle(undefined)).toBe(PUSH_TITLE_FALLBACK)
  })

  it('keeps a long barn name to 40 characters', () => {
    const long = 'North Pasture Breeding Barn and Lesson Program'
    const title = pushNotificationTitle(long)
    expect(long.length).toBeGreaterThan(PUSH_TITLE_MAX)
    expect(title.length).toBeLessThanOrEqual(PUSH_TITLE_MAX)
    expect(title.endsWith('…')).toBe(true)
    expect(title.startsWith('North Pasture Breeding Barn')).toBe(true)
  })

  it('is what every push sender puts in the title', () => {
    const dispatch = readFileSync(new URL('../../supabase/functions/dispatch-alerts/index.ts', import.meta.url), 'utf8')
    const notify = readFileSync(new URL('../../supabase/functions/notify-barn/index.ts', import.meta.url), 'utf8')
    const low = readFileSync(new URL('../../supabase/functions/low-feed/index.ts', import.meta.url), 'utf8')
    expect(dispatch).toContain('pushNotificationTitle')
    expect(dispatch).not.toContain("title: 'Did You Feed?'")
    expect(notify).toContain('pushNotificationTitle')
    expect(notify).not.toContain("title: 'Did You Feed?'")
    expect(low).toContain('pushNotificationTitle(barn?.name)')
    expect(low).not.toContain("title: 'Low feed'")
    expect(low).not.toContain("title: 'Did You Feed?'")
  })
})
