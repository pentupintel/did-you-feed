import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LIVE_APP_ORIGINS } from '../domain/billing'
import {
  IPHONE_14_PORTRAIT,
  STORE_BILLING_ORIGIN,
  billingRequestOrigin,
  nativeSafeInsets,
  offerHomeScreenInstall,
  shouldOpenStripeOutsideApp,
  showWebPushSetup,
  storeChromeLayout,
  stripeUrlToOpen,
} from './shell'

describe('store app switches', () => {
  it('hides home-screen install prompts only inside the store app', () => {
    expect(offerHomeScreenInstall({ nativePlatform: false, standalone: false, choice: null })).toBe(true)
    expect(offerHomeScreenInstall({ nativePlatform: false, standalone: true, choice: null })).toBe(false)
    expect(offerHomeScreenInstall({ nativePlatform: false, standalone: false, choice: 'later' })).toBe(false)
    expect(offerHomeScreenInstall({ nativePlatform: false, standalone: false, choice: 'added' })).toBe(false)
    expect(offerHomeScreenInstall({ nativePlatform: true, standalone: false, choice: null })).toBe(false)
  })

  it('skips web push setup in the store app and leaves it on the website', () => {
    expect(showWebPushSetup(false)).toBe(true)
    expect(showWebPushSetup(true)).toBe(false)
  })

  it('sends the live site as the Stripe return address from the store app', () => {
    expect(STORE_BILLING_ORIGIN).toBe(LIVE_APP_ORIGINS[0])
    expect(STORE_BILLING_ORIGIN).toBe('https://app.didyoufeed.com')
    expect(billingRequestOrigin({ nativePlatform: false, pageOrigin: 'https://app.didyoufeed.com' })).toBe(
      'https://app.didyoufeed.com',
    )
    expect(billingRequestOrigin({ nativePlatform: false, pageOrigin: 'http://127.0.0.1:43123' })).toBe(
      'http://127.0.0.1:43123',
    )
    expect(billingRequestOrigin({ nativePlatform: true, pageOrigin: 'capacitor://localhost' })).toBe(
      'https://app.didyoufeed.com',
    )
    expect(billingRequestOrigin({ nativePlatform: true, pageOrigin: 'https://localhost' })).toBe(
      'https://app.didyoufeed.com',
    )
    expect(shouldOpenStripeOutsideApp(false)).toBe(false)
    expect(shouldOpenStripeOutsideApp(true)).toBe(true)
    expect(stripeUrlToOpen('https://billing.stripe.com/p/session/test')).toBe('https://billing.stripe.com/p/session/test')
    expect(stripeUrlToOpen('http://billing.stripe.com/p/session/test')).toBeNull()
    expect(stripeUrlToOpen('capacitor://localhost/#/profile')).toBeNull()
    expect(stripeUrlToOpen('')).toBeNull()
    expect(stripeUrlToOpen(null)).toBeNull()
  })

  it('clears the status bar and home indicator on a 390 by 844 iPhone', () => {
    expect(
      nativeSafeInsets({ platform: 'ios', width: 390, height: 844, reportedTop: 0, reportedBottom: 0 }),
    ).toEqual({ top: IPHONE_14_PORTRAIT.safeTop, bottom: IPHONE_14_PORTRAIT.safeBottom })
    expect(
      nativeSafeInsets({ platform: 'ios', width: 390, height: 844, reportedTop: 47, reportedBottom: 34 }),
    ).toEqual({ top: 47, bottom: 34 })
    expect(
      nativeSafeInsets({ platform: 'ios', width: 393, height: 852, reportedTop: 0, reportedBottom: 0 }),
    ).toEqual({ top: 0, bottom: 0 })
    expect(
      nativeSafeInsets({ platform: 'android', width: 390, height: 844, reportedTop: 0, reportedBottom: 0 }),
    ).toEqual({ top: 0, bottom: 0 })
    expect(
      nativeSafeInsets({ platform: 'web', width: 390, height: 844, reportedTop: 0, reportedBottom: 0 }),
    ).toEqual({ top: 0, bottom: 0 })

    const insets = nativeSafeInsets({ platform: 'ios', width: 390, height: 844, reportedTop: 0, reportedBottom: 0 })
    const layout = storeChromeLayout({
      screenHeight: IPHONE_14_PORTRAIT.height,
      safeTop: insets.top,
      safeBottom: insets.bottom,
      topPadding: 20,
      brandHeight: 72,
      topPaddingBottom: 16,
      tabHeight: 56,
    })
    expect(layout.brandTop).toBeGreaterThanOrEqual(insets.top)
    expect(layout.tabBottom).toBeLessThanOrEqual(IPHONE_14_PORTRAIT.height - insets.bottom)
    expect(layout.topBarBottom).toBeLessThan(layout.tabTop)
    expect(layout.overlaps).toBe(false)
    expect(layout.brandTop).toBe(67)
    expect(layout.tabTop).toBe(754)
  })
})

describe('store app wiring', () => {
  it('keeps the website path and gates the native path', () => {
    const billing = readFileSync(new URL('../data/billing.ts', import.meta.url), 'utf8')
    expect(billing).toContain('billingRequestOrigin')
    expect(billing).toContain('shouldOpenStripeOutsideApp')
    expect(billing).toContain('location.assign(opened)')
    expect(billing).toContain('Browser.open')
    const access = readFileSync(new URL('../screens/Access.tsx', import.meta.url), 'utf8')
    const panel = access.slice(access.indexOf('export function PushPanel'), access.indexOf('function urlBase64ToUint8Array'))
    expect(panel).toContain('showWebPushSetup')
    expect(panel).toContain('Turn on notifications')
    expect(panel).toContain('existing.unsubscribe()')
    const install = readFileSync(new URL('../ui/InstallApp.tsx', import.meta.url), 'utf8')
    expect(install).toContain('runningInStoreApp')
    expect(install).toContain('offerHomeScreenInstall')
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    const reclaim = remote.slice(remote.indexOf('export async function reclaimPushSubscription'))
    expect(reclaim).toContain('showWebPushSetup')
    expect(reclaim).toContain('TODO: native push')
    const config = readFileSync(new URL('../../capacitor.config.ts', import.meta.url), 'utf8')
    expect(config).toContain("appId: 'com.didyoufeed.app'")
    expect(config).toContain("appName: 'Did You Feed?'")
    expect(config).toContain("webDir: 'dist'")
    expect(config).not.toContain('server.url')
    expect(config).not.toContain('app.didyoufeed.com')
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    expect(css).toContain('html.native-shell .topbar')
    expect(css).toContain('html.native-shell .tabs')
    expect(css).toContain('--native-safe-top')
    expect(css).toContain('--native-safe-bottom')
  })
})
