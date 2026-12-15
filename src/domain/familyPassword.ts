const SKIP_KEY = 'dyf-family-password-skip'

type Store = {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

function readIds(store: Store): string[] {
  try {
    const raw = store.getItem(SKIP_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    if (!Array.isArray(parsed)) return []
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)
  } catch {
    return []
  }
}

/** Remember Skip for now on this phone. The server write is not required. */
export function rememberPasswordSkip(store: Store, userId: string): void {
  if (!userId) return
  const ids = readIds(store).filter((id) => id !== userId)
  ids.push(userId)
  try {
    store.setItem(SKIP_KEY, JSON.stringify(ids.slice(-20)))
  } catch {
    /* private mode */
  }
}

export function passwordSkipRemembered(store: Store, userId: string | null): boolean {
  if (!userId) return false
  return readIds(store).includes(userId)
}

/** A remembered skip wins over the server still asking. */
export function shouldOfferFamilyPassword(input: { serverSaysPrompt: boolean; skipped: boolean }): boolean {
  if (input.skipped) return false
  return input.serverSaysPrompt
}
