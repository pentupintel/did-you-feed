import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { homePopupLine, inAppBrowser, inAppSteps, installPlatform, installSkipNote } from './install'
import { SIGNUP_SOURCE_KEY, cleanSourceText, firstTouch, isMissingSourceColumn, parseStoredSource, sourceEventProps, sourceFromLanding } from './signupSource'

const FB_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/476.0.0.42.109;FBBV/1;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5.1;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5;FBRV/0]'
const FB_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/476.0.0.42.109;]'
const IG_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0 (iPhone14,5; iOS 17_5; en_US)'
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const NOW = new Date('2026-12-14T22:00:00Z')

describe('in-app browser detection', () => {
  it('spots Facebook and Instagram, not Safari or Chrome', () => {
    expect(inAppBrowser(FB_IOS)).toBe('facebook')
    expect(inAppBrowser(FB_ANDROID)).toBe('facebook')
    expect(inAppBrowser(IG_IOS)).toBe('instagram')
    expect(inAppBrowser(SAFARI)).toBeNull()
    expect(inAppBrowser(CHROME_ANDROID)).toBeNull()
    expect(inAppBrowser('')).toBeNull()
  })
  it('tells them to leave the in-app browser first, then sign in again', () => {
    const ios = inAppSteps('facebook', installPlatform(FB_IOS))
    expect(ios[0]).toMatchObject({ strong: '•••' })
    expect(ios[1]).toMatchObject({ strong: 'Open in Safari' })
    expect(ios[2].strong).toBe('username and password')
    expect(inAppSteps('facebook', installPlatform(FB_ANDROID))[1]).toMatchObject({ strong: 'Open in browser' })
  })
  it('home popup line points to ••• in the in-app browser, Share elsewhere', () => {
    expect(homePopupLine('ios-safari', false, 'facebook')).toMatchObject({ strong: '•••', strong2: 'Open in Safari' })
    expect(homePopupLine('ios-safari', false)).toMatchObject({ strong: 'Share' })
  })
  it('the skip note is gentle and still says reminders need the home-screen app', () => {
    for (const app of ['facebook', 'instagram', null] as const) {
      const note = installSkipNote(app)
      expect(note).toMatch(/^That's okay\./)
      expect(note).toMatch(/home-screen app/)
      expect(note.toLowerCase()).not.toContain('family')
    }
  })
})

describe('first-touch source', () => {
  const base = { pathname: '/', selfOrigin: 'https://app.didyoufeed.com', now: NOW }
  it('keeps utm, src_btn and src_ref; keeps only whether fbclid was there', () => {
    const s = sourceFromLanding({ ...base, search: '?utm_source=facebook&utm_medium=social&fbclid=IwAR0secret&src_btn=home_hero&src_ref=m.facebook.com', referrer: 'https://didyoufeed.com/' })
    expect(s).toMatchObject({ v: 1, utm_source: 'facebook', utm_medium: 'social', fbclid: true, src_btn: 'home_hero', src_ref: 'm.facebook.com', referrer: 'https://didyoufeed.com', landing_path: '/', landed_at: NOW.toISOString() })
    expect(JSON.stringify(s)).not.toContain('IwAR0secret')
  })
  it('referrer is an origin only, and never the app itself', () => {
    expect(sourceFromLanding({ ...base, search: '', referrer: 'https://lm.facebook.com/l.php?u=x&h=y' }).referrer).toBe('https://lm.facebook.com')
    expect(sourceFromLanding({ ...base, search: '', referrer: 'https://app.didyoufeed.com/#/today' }).referrer).toBeUndefined()
    expect(sourceFromLanding({ ...base, search: '', referrer: '' })).toMatchObject({ fbclid: false })
  })
  it('cleans odd characters and long values', () => {
    expect(cleanSourceText('<script>x</script>')).toBe('scriptx/script')
    expect(cleanSourceText('a'.repeat(300))?.length).toBe(100)
    expect(cleanSourceText('   ')).toBeUndefined()
  })
  it('first touch wins and stored values are re-checked', () => {
    const first = sourceFromLanding({ ...base, search: '?utm_source=facebook', referrer: '' })
    const later = sourceFromLanding({ ...base, search: '?utm_source=google', referrer: '' })
    expect(firstTouch(first, later).utm_source).toBe('facebook')
    expect(firstTouch(null, later).utm_source).toBe('google')
    const round = parseStoredSource(JSON.stringify(first))
    expect(round).toEqual(first)
    expect(parseStoredSource('{"v":2}')).toBeNull()
    expect(parseStoredSource('not json')).toBeNull()
    expect(parseStoredSource(JSON.stringify({ ...first, referrer: 'https://x.com/path?q=1' }))?.referrer).toBeUndefined()
    expect(SIGNUP_SOURCE_KEY).toBe('dyf-first-touch')
  })
  it('event properties are flat and carry no fbclid value', () => {
    const s = sourceFromLanding({ ...base, search: '?utm_source=facebook&fbclid=abc&src_btn=home_hero', referrer: 'https://didyoufeed.com/' })
    expect(sourceEventProps(s)).toEqual({ source: 'facebook', src_btn: 'home_hero' })
    expect(Object.keys(sourceEventProps(s))).toHaveLength(2)
    const viaSite = sourceFromLanding({ ...base, search: '?fbclid=abc&src_ref=m.facebook.com', referrer: 'https://didyoufeed.com/' })
    expect(sourceEventProps(viaSite)).toEqual({ source: 'm.facebook.com (fbclid)', src_btn: 'none' })
    expect(sourceEventProps(sourceFromLanding({ ...base, search: '', referrer: '' }))).toEqual({ source: 'direct', src_btn: 'none' })
    expect(sourceEventProps(null)).toEqual({ source: 'unknown', src_btn: 'none' })
    expect(JSON.stringify(sourceEventProps(viaSite))).not.toContain('abc')
  })
  it('recognises the missing-column error so signup still works before the migration', () => {
    expect(isMissingSourceColumn("Could not find the 'signup_source' column of 'barns' in the schema cache")).toBe(true)
    expect(isMissingSourceColumn('new row violates row-level security policy')).toBe(false)
  })
})

describe('build 126 wiring', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
  it('migration only adds a nullable jsonb column with a size check', () => {
    const sql = read('../../supabase/migrations/20261214230000_signup_source.sql').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')
    expect(sql).toMatch(/add column if not exists signup_source jsonb;/)
    expect(sql).not.toMatch(/not null/i)
    expect(sql).not.toMatch(/drop |policy|grant /i)
  })
  it('barn creation retries without signup_source when the column is missing', () => {
    const remote = read('../data/remote.ts')
    expect(remote).toMatch(/isMissingSourceColumn\(error\.message\)/)
    expect(remote).toMatch(/delete created\.signup_source/)
  })
  it('captures first touch and starts analytics at startup; fires the three events', () => {
    expect(read('../main.tsx')).toMatch(/captureFirstTouch\(\)\nstartAnalytics\(\)/)
    expect(read('../screens/SignIn.tsx')).toMatch(/trackEvent\('signup_completed'/)
    expect(read('../screens/Onboarding.tsx')).toMatch(/trackEvent\('onboarding_done'/)
    expect(read('../screens/Onboarding.tsx')).toMatch(/trackEvent\('home_screen_skipped'/)
    expect(read('../screens/SignIn.tsx')).toMatch(/trackEvent\('home_screen_skipped'/)
  })
  it('the scary skip warning is gone', () => {
    for (const f of ['../screens/Onboarding.tsx', '../screens/SignIn.tsx']) {
      expect(read(f)).not.toContain("You won't get feeding alerts until you add it")
      expect(read(f)).not.toContain('Skip anyway')
    }
  })
})
