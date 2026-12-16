import { Capacitor } from '@capacitor/core'
import type { StorePlatform } from './shell'

/** True only inside the Capacitor iOS or Android shell. The website stays false. */
export function runningInStoreApp(): boolean {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

/** Apple subscriptions run only in the iOS store app. The website and Android stay off this path. */
export function appleBillingEnabled(): boolean {
  return runningInStoreApp() && storePlatform() === 'ios'
}

export function storePlatform(): StorePlatform {
  try {
    const platform = Capacitor.getPlatform()
    if (platform === 'ios' || platform === 'android') return platform
  } catch {
    /* browser, or Capacitor is unavailable */
  }
  return 'web'
}
