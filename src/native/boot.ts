import { SystemBars, SystemBarsStyle } from '@capacitor/core'
import { nativeSafeInsets } from './shell'
import { runningInStoreApp, storePlatform } from './runtime'

function reportedInset(side: 'top' | 'bottom'): number {
  if (typeof document === 'undefined') return 0
  const probe = document.createElement('div')
  probe.style.position = 'absolute'
  probe.style.visibility = 'hidden'
  probe.style.pointerEvents = 'none'
  probe.style.paddingTop = side === 'top' ? 'env(safe-area-inset-top, 0px)' : 'env(safe-area-inset-bottom, 0px)'
  document.documentElement.appendChild(probe)
  const value = Number.parseFloat(getComputedStyle(probe).paddingTop)
  probe.remove()
  return Number.isFinite(value) ? value : 0
}

/** Apply the store-app class and safe-area fallback. No-op on the website. */
export function bootNativeShell(): void {
  if (typeof document === 'undefined' || !runningInStoreApp()) return
  document.documentElement.classList.add('native-shell')
  const insets = nativeSafeInsets({
    platform: storePlatform(),
    width: window.innerWidth,
    height: window.innerHeight,
    reportedTop: reportedInset('top'),
    reportedBottom: reportedInset('bottom'),
  })
  document.documentElement.style.setProperty('--native-safe-top', `${insets.top}px`)
  document.documentElement.style.setProperty('--native-safe-bottom', `${insets.bottom}px`)
  void SystemBars.setStyle({ style: SystemBarsStyle.Dark }).catch(() => {
    /* a missing bar style must not block the barn */
  })
  // The website's service worker registers web push. It does not run in the store app.
  void unregisterWebPushWorker()
}

async function unregisterWebPushWorker(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      const registrations = await navigator.serviceWorker.getRegistrations()
      await Promise.all(registrations.map((registration) => registration.unregister()))
    }
  } catch {
    /* the bundled files still load without a worker */
  }
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys()
      await Promise.all(keys.map((key) => caches.delete(key)))
    }
  } catch {
    /* ignore */
  }
}
