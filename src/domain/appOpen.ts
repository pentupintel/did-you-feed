/**
 * Build 127: app-open tracking. Pure helpers, no network.
 * Records, per signed-in member per barn, whether they open from the home screen, the device type,
 * and when they last opened it. Nothing is shown in the app.
 */

export type AppDevice = 'iphone' | 'android' | 'desktop' | 'other'

export const APP_OPEN_THROTTLE_MS = 10 * 60 * 1000

/** Coarse device type from the user agent. The user agent itself is never sent or stored. */
export function classifyDevice(userAgent: string | null | undefined, hints: { platform?: string | null; maxTouchPoints?: number | null } = {}): AppDevice {
  const ua = userAgent ?? ''
  // iPadOS reports itself as a Mac; touch points tell it apart from a desktop Mac.
  const iPadOsDesktop = hints.platform === 'MacIntel' && (hints.maxTouchPoints ?? 0) > 1
  if (/iPhone|iPad|iPod/i.test(ua) || iPadOsDesktop) return 'iphone'
  if (/Android/i.test(ua)) return 'android'
  if (/Windows|Macintosh|Mac OS X|Linux|CrOS|X11/i.test(ua)) return 'desktop'
  return 'other'
}

export function isAppDevice(value: unknown): value is AppDevice {
  return value === 'iphone' || value === 'android' || value === 'desktop' || value === 'other'
}

export interface AppOpenMark {
  at: number
  standalone: boolean
  device: AppDevice
}

/**
 * Client-side mirror of the server throttle: send again only if the last send for this
 * user and barn is at least 10 minutes old, or the home-screen state or device changed.
 */
export function shouldSendAppOpen(last: AppOpenMark | null | undefined, next: AppOpenMark): boolean {
  if (!last) return true
  if (last.standalone !== next.standalone || last.device !== next.device) return true
  return next.at - last.at >= APP_OPEN_THROTTLE_MS
}

/** The function (or its columns) is not there yet because the migration has not been applied. */
export function isMissingAppOpenRpc(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false
  if (error.code === 'PGRST202' || error.code === '42883' || error.code === '42703') return true
  const message = error.message ?? ''
  const ours = /record_app_open|last_opened_at|last_open_standalone|ever_standalone|last_device|first_standalone_at/i.test(message)
  return ours && /does not exist|schema cache|could not find/i.test(message)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isBarnUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID.test(value)
}
