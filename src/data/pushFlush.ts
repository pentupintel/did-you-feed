/** First retry waits this long. Later retries double until the cap. */
export const PUSH_FLUSH_MIN_MS = 5_000
export const PUSH_FLUSH_MAX_MS = 60_000

/**
 * A notify-barn response of retry:true must not be called again immediately.
 * Success clears the wait. The first retry is 5 seconds, then 10, 20, 40, and 60.
 */
export function nextNotifyDelay(previousMs: number, retry: boolean): number {
  if (!retry) return 0
  if (previousMs < PUSH_FLUSH_MIN_MS) return PUSH_FLUSH_MIN_MS
  return Math.min(previousMs * 2, PUSH_FLUSH_MAX_MS)
}

/** A flush already running keeps one follow-up. It does not start a second call. */
export function pushFlushJoin(inFlight: boolean): 'run' | 'wait' {
  return inFlight ? 'wait' : 'run'
}
