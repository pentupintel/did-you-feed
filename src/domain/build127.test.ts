import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { APP_OPEN_THROTTLE_MS, classifyDevice, isBarnUuid, isMissingAppOpenRpc, shouldSendAppOpen } from './appOpen'

const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
const FB_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/476.0.0.42.109;]'
const IPAD = 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'

describe('device classifier', () => {
  it('sorts phones, tablets and computers into four labels', () => {
    expect(classifyDevice(SAFARI)).toBe('iphone')
    expect(classifyDevice(FB_IOS)).toBe('iphone')
    expect(classifyDevice(IPAD)).toBe('iphone')
    expect(classifyDevice(CHROME_ANDROID)).toBe('android')
    expect(classifyDevice(WINDOWS)).toBe('desktop')
    expect(classifyDevice(MAC)).toBe('desktop')
  })
  it('an iPad that calls itself a Mac is still an iPhone-type device', () => {
    expect(classifyDevice(MAC, { platform: 'MacIntel', maxTouchPoints: 5 })).toBe('iphone')
    expect(classifyDevice(MAC, { platform: 'MacIntel', maxTouchPoints: 0 })).toBe('desktop')
  })
  it('unknown or empty agents are other', () => {
    expect(classifyDevice('')).toBe('other')
    expect(classifyDevice(null)).toBe('other')
    expect(classifyDevice('SomethingOdd/1.0')).toBe('other')
  })
})

describe('app-open throttle', () => {
  const t0 = 1_000_000
  it('always sends the first open', () => {
    expect(shouldSendAppOpen(null, { at: t0, standalone: false, device: 'iphone' })).toBe(true)
  })
  it('skips a repeat within 10 minutes when nothing changed', () => {
    const last = { at: t0, standalone: false, device: 'iphone' as const }
    expect(shouldSendAppOpen(last, { at: t0 + 60_000, standalone: false, device: 'iphone' })).toBe(false)
    expect(shouldSendAppOpen(last, { at: t0 + APP_OPEN_THROTTLE_MS - 1, standalone: false, device: 'iphone' })).toBe(false)
  })
  it('sends again after 10 minutes', () => {
    const last = { at: t0, standalone: false, device: 'iphone' as const }
    expect(shouldSendAppOpen(last, { at: t0 + APP_OPEN_THROTTLE_MS, standalone: false, device: 'iphone' })).toBe(true)
  })
  it('sends right away when the home screen or device changed', () => {
    const last = { at: t0, standalone: false, device: 'iphone' as const }
    expect(shouldSendAppOpen(last, { at: t0 + 1000, standalone: true, device: 'iphone' })).toBe(true)
    expect(shouldSendAppOpen(last, { at: t0 + 1000, standalone: false, device: 'desktop' })).toBe(true)
  })
  it('is 10 minutes', () => {
    expect(APP_OPEN_THROTTLE_MS).toBe(600_000)
  })
})

describe('graceful fallback before the migration', () => {
  it('treats a missing function or column as "not there yet"', () => {
    expect(isMissingAppOpenRpc({ code: 'PGRST202', message: 'Could not find the function public.record_app_open(p_barn_id, p_device, p_standalone) in the schema cache' })).toBe(true)
    expect(isMissingAppOpenRpc({ code: '42883', message: 'function public.record_app_open(uuid, boolean, text) does not exist' })).toBe(true)
    expect(isMissingAppOpenRpc({ code: '42703', message: 'column "last_opened_at" of relation "members" does not exist' })).toBe(true)
    expect(isMissingAppOpenRpc({ message: 'column m.ever_standalone does not exist' })).toBe(true)
  })
  it('does not mistake other errors for a missing migration', () => {
    expect(isMissingAppOpenRpc({ code: '42501', message: 'permission denied for function record_app_open' })).toBe(false)
    expect(isMissingAppOpenRpc({ code: 'PGRST301', message: 'JWT expired' })).toBe(false)
    expect(isMissingAppOpenRpc(null)).toBe(false)
  })
  it('the sender swallows every error and stops calling once the function is missing', () => {
    const src = readFileSync(new URL('../data/appOpen.ts', import.meta.url), 'utf8')
    expect(src).toMatch(/catch \{/)
    expect(src).toMatch(/isMissingAppOpenRpc\(error\)\) unavailable = true/)
    expect(src).not.toMatch(/console\./)
  })
  it('only sends a real barn id', () => {
    expect(isBarnUuid('5b1f0c1e-2d3a-4b5c-8d9e-0f1a2b3c4d5e')).toBe(true)
    expect(isBarnUuid('local')).toBe(false)
    expect(isBarnUuid(null)).toBe(false)
  })
})

describe('build 127 wiring', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
  it('migration adds the five columns, a device check, and a caller-only throttled function', () => {
    const sql = read('../../supabase/migrations/20261215120000_app_opens.sql').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')
    for (const col of ['last_opened_at timestamptz', 'last_open_standalone boolean', 'ever_standalone boolean not null default false', 'last_device text', 'first_standalone_at timestamptz']) {
      expect(sql).toContain('add column if not exists ' + col)
    }
    expect(sql).toMatch(/security definer/)
    expect(sql).toMatch(/m\.user_id = uid/)
    expect(sql).toMatch(/interval '10 minutes'/)
    expect(sql).toMatch(/grant execute on function public\.record_app_open\(uuid, boolean, text\) to authenticated;/)
    expect(sql).toMatch(/revoke all on function public\.record_app_open\(uuid, boolean, text\) from anon;/)
    expect(sql).not.toMatch(/drop |create policy|user_agent/i)
  })
  it('records opens on start and when the app comes back, with no UI', () => {
    const app = read('../App.tsx')
    expect(app).toMatch(/useAppOpenTracking\(/)
    const hook = read('../data/useAppOpenTracking.ts')
    expect(hook).toMatch(/visibilitychange/)
    expect(hook).toMatch(/visibilityState === 'visible'/)
    expect(read('../data/appOpen.ts')).toMatch(/rpc\('record_app_open'/)
  })
})
