import { inject, track, type BeforeSendEvent } from '@vercel/analytics'

/**
 * Vercel Web Analytics (build 126). Page views and custom events only reach Vercel once
 * Web Analytics is enabled on the app project; until then the script request fails quietly.
 * Custom events need a Vercel Pro (or higher) plan.
 */
export type AppEvent = 'signup_completed' | 'onboarding_done' | 'home_screen_skipped'

/** Drop the fbclid (and any other click id) from page URLs before they are sent. */
export function scrubAnalyticsUrl(url: string): string {
  try {
    const u = new URL(url)
    for (const key of ['fbclid', 'gclid', 'msclkid']) u.searchParams.delete(key)
    return u.toString()
  } catch {
    return url
  }
}

let started = false
export function startAnalytics(): void {
  if (started || typeof window === 'undefined') return
  started = true
  try {
    inject({
      mode: 'production',
      beforeSend: (event: BeforeSendEvent) => ({ ...event, url: scrubAnalyticsUrl(event.url) }),
    })
  } catch {
    /* analytics must never break the app */
  }
}

export function trackEvent(name: AppEvent, props: Record<string, string | boolean | number> = {}): void {
  try {
    track(name, props)
  } catch {
    /* ignore */
  }
}
