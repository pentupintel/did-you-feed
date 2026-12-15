import { supabase } from './supabase'
import { isStandalone } from '../domain/install'
import { classifyDevice, isBarnUuid, isMissingAppOpenRpc, shouldSendAppOpen, type AppOpenMark } from '../domain/appOpen'

/**
 * Build 127: quietly record that this signed-in person opened the app in this barn.
 * Fire-and-forget. Every error is ignored, including "function not found" before the
 * migration is applied; after that the calls stop for the rest of this page load.
 */

/** Same check the install screens use (src/ui/InstallApp.tsx runningStandalone). */
function openedFromHomeScreen(): boolean {
  if (typeof window === 'undefined') return false
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  const mode = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches
  return isStandalone({ displayMode: mode ? 'standalone' : 'browser', navigatorStandalone: standalone })
}

const marks = new Map<string, AppOpenMark>()
const inFlight = new Set<string>()
let unavailable = false

export function recordAppOpen(input: { userId: string | null | undefined; barnId: string | null | undefined }): void {
  try {
    const client = supabase
    const { userId, barnId } = input
    if (!client || unavailable || !userId || !isBarnUuid(barnId)) return
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    const key = userId + ':' + barnId
    if (inFlight.has(key)) return
    const next: AppOpenMark = {
      at: Date.now(),
      standalone: openedFromHomeScreen(),
      device: classifyDevice(typeof navigator === 'undefined' ? '' : navigator.userAgent, {
        platform: typeof navigator === 'undefined' ? null : navigator.platform,
        maxTouchPoints: typeof navigator === 'undefined' ? null : navigator.maxTouchPoints,
      }),
    }
    if (!shouldSendAppOpen(marks.get(key), next)) return
    inFlight.add(key)
    void client
      .rpc('record_app_open', { p_barn_id: barnId, p_standalone: next.standalone, p_device: next.device })
      .then(({ error }) => {
        if (!error) marks.set(key, next)
        else if (isMissingAppOpenRpc(error)) unavailable = true
      })
      .then(
        () => inFlight.delete(key),
        () => inFlight.delete(key),
      )
  } catch {
    /* tracking must never affect the app */
  }
}
