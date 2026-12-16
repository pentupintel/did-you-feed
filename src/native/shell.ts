import { LIVE_APP_ORIGINS } from '../domain/billing'
import type { InstallChoice } from '../domain/install'

/** Stripe return addresses the live functions already allow. A bundled app's own address is not one of them. */
export const STORE_BILLING_ORIGIN = LIVE_APP_ORIGINS[0]

export type StorePlatform = 'ios' | 'android' | 'web'

/** iPhone 14 / 13 / 12 logical portrait. Status bar 47, home indicator 34. */
export const IPHONE_14_PORTRAIT = { width: 390, height: 844, safeTop: 47, safeBottom: 34 } as const

/**
 * Home-screen install steps, the install banner, and the in-app browser box
 * belong on the website. The store app is already installed.
 */
export function offerHomeScreenInstall(input: {
  nativePlatform: boolean
  standalone: boolean
  choice: InstallChoice | null
}): boolean {
  if (input.nativePlatform) return false
  return !input.standalone && !input.choice
}

/** Web push needs a home-screen browser. The store app must not call it. */
export function showWebPushSetup(nativePlatform: boolean): boolean {
  return !nativePlatform
}

/**
 * Checkout and the billing portal reject any return address except the live site.
 * The website keeps sending its own address. The store app sends the live site.
 */
export function billingRequestOrigin(input: { nativePlatform: boolean; pageOrigin: string }): string {
  if (input.nativePlatform) return STORE_BILLING_ORIGIN
  return input.pageOrigin
}

/** Stripe stays out of the app web view. The website still navigates in place. */
export function shouldOpenStripeOutsideApp(nativePlatform: boolean): boolean {
  return nativePlatform
}

/** Only an https link from our own billing call is opened. */
export function stripeUrlToOpen(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:') return null
    return parsed.toString()
  } catch {
    return null
  }
}

/**
 * Reported insets win. When an iPhone 14-sized web view reports nothing,
 * use the known status bar and home indicator so the bars do not cover the app.
 * Android is left at 0 here: its system bars already pad the web view when
 * the CSS insets are missing, and a second pad would leave a gap.
 */
export function nativeSafeInsets(input: {
  platform: StorePlatform
  width: number
  height: number
  reportedTop: number
  reportedBottom: number
}): { top: number; bottom: number } {
  const top = Number.isFinite(input.reportedTop) && input.reportedTop > 0 ? input.reportedTop : 0
  const bottom = Number.isFinite(input.reportedBottom) && input.reportedBottom > 0 ? input.reportedBottom : 0
  if (top > 0 || bottom > 0) return { top, bottom }
  if (
    input.platform === 'ios' &&
    input.width === IPHONE_14_PORTRAIT.width &&
    input.height === IPHONE_14_PORTRAIT.height
  ) {
    return { top: IPHONE_14_PORTRAIT.safeTop, bottom: IPHONE_14_PORTRAIT.safeBottom }
  }
  return { top: 0, bottom: 0 }
}

/**
 * Top bar and tab bar boxes for a portrait phone.
 * Brand art starts below the status bar. Tab buttons end above the home indicator.
 */
export function storeChromeLayout(input: {
  screenHeight: number
  safeTop: number
  safeBottom: number
  topPadding: number
  brandHeight: number
  topPaddingBottom: number
  tabHeight: number
}): {
  brandTop: number
  topBarBottom: number
  tabTop: number
  tabBottom: number
  overlaps: boolean
} {
  const brandTop = input.safeTop + input.topPadding
  const topBarBottom = brandTop + input.brandHeight + input.topPaddingBottom
  const tabBottom = input.screenHeight - input.safeBottom
  const tabTop = tabBottom - input.tabHeight
  return {
    brandTop,
    topBarBottom,
    tabTop,
    tabBottom,
    overlaps: topBarBottom > tabTop,
  }
}
