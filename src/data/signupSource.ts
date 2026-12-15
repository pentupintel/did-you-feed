import { SIGNUP_SOURCE_KEY, firstTouch, parseStoredSource, sourceFromLanding, type SignupSource } from '../domain/signupSource'

/** Run once at startup, before anything changes the URL. Keeps the first visit's source. */
export function captureFirstTouch(): SignupSource | null {
  if (typeof window === 'undefined') return null
  try {
    const stored = parseStoredSource(localStorage.getItem(SIGNUP_SOURCE_KEY))
    if (stored) return stored
    const landing = sourceFromLanding({
      search: location.search,
      referrer: document.referrer,
      pathname: location.pathname,
      selfOrigin: location.origin,
      now: new Date(),
    })
    const source = firstTouch(stored, landing)
    localStorage.setItem(SIGNUP_SOURCE_KEY, JSON.stringify(source))
    return source
  } catch {
    return null
  }
}

export function readFirstTouch(): SignupSource | null {
  try {
    return parseStoredSource(localStorage.getItem(SIGNUP_SOURCE_KEY))
  } catch {
    return null
  }
}
