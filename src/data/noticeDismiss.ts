const KEY = 'dyf-dismissed-notices'

export function loadDismissedNotices(): Set<string> {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((item) => typeof item === 'string'))
  } catch {
    return new Set()
  }
}

/** Hide one notice on this phone. The chore is unchanged, and other phones are not told. */
export function dismissNotice(id: string): void {
  const next = loadDismissedNotices()
  next.add(id)
  try {
    localStorage.setItem(KEY, JSON.stringify([...next]))
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new Event('dyf-notice-dismiss'))
}

export function clearDismissedNotices(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* private mode */
  }
}
