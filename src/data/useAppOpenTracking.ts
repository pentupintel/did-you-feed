import { useEffect } from 'react'
import { recordAppOpen } from './appOpen'

/** Build 127: record an app open once auth and barn are known, and again when the app comes back to the front. */
export function useAppOpenTracking(input: { signedIn: boolean; userId: string | null; barnId: string | null }): void {
  const { signedIn, userId, barnId } = input
  useEffect(() => {
    if (!signedIn || !userId || !barnId) return
    recordAppOpen({ userId, barnId })
    const onVisible = () => {
      if (document.visibilityState === 'visible') recordAppOpen({ userId, barnId })
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [signedIn, userId, barnId])
}
