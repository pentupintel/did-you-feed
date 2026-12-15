/** The one-time welcome note for a new owner, shown right after they finish setting up their barn. */

export const WELCOME_EMAIL = 'hello@didyoufeed.com'

export const WELCOME_TITLE = 'Welcome to Did You Feed?'

export function welcomePendingKey(userId: string): string {
  return 'dyf-welcome-pending:' + userId
}

export function welcomeSeenKey(userId: string): string {
  return 'dyf-welcome-seen:' + userId
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function store(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Called when a new owner finishes barn setup. Helpers and sitters never call this. */
export function markWelcomePending(userId: string | null | undefined, storage: Store | null = store()): void {
  if (!userId || !storage) return
  try {
    if (storage.getItem(welcomeSeenKey(userId))) return
    storage.setItem(welcomePendingKey(userId), '1')
  } catch {
    /* storage blocked: skip the note */
  }
}

/** True only for the owner who just finished setup, and only until the note is closed. */
export function shouldShowWelcome(userId: string | null | undefined, storage: Store | null = store()): boolean {
  if (!userId || !storage) return false
  try {
    return storage.getItem(welcomePendingKey(userId)) === '1' && !storage.getItem(welcomeSeenKey(userId))
  } catch {
    return false
  }
}

/** Closing it, by Back or by Got it, means it never shows again for this person on this phone. */
export function dismissWelcome(userId: string | null | undefined, storage: Store | null = store()): void {
  if (!userId || !storage) return
  try {
    storage.setItem(welcomeSeenKey(userId), '1')
    storage.removeItem(welcomePendingKey(userId))
  } catch {
    /* ignore */
  }
}
