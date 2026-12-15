/** Where Supabase sends the browser after a reset email. The query string stays on this path. */
export function passwordResetRedirect(origin: string): string {
  return `${origin.replace(/\/$/, '')}/reset-password`
}

export function isPasswordResetPath(pathname: string): boolean {
  return /^\/reset-password\/?$/.test(pathname)
}

export type RecoveryArrival =
  | { kind: 'code'; code: string }
  | { kind: 'otp'; tokenHash: string }
  | { kind: 'error'; expired: boolean; message: string }
  | { kind: 'missing' }

const EXPIRED = 'That link has expired. Send a new one and open it on this phone.'
const INVALID = "That reset link doesn't work. Send a new one."

function paramsFrom(value: string): URLSearchParams {
  const raw = value.replace(/^[?#]/, '')
  const hashRoute = raw.match(/^\/[^?]*\?(.*)$/)
  return new URLSearchParams(hashRoute?.[1] ?? raw)
}

function first(search: URLSearchParams, hash: URLSearchParams, key: string): string {
  return (search.get(key) ?? hash.get(key) ?? '').trim()
}

function looksExpired(code: string, description: string): boolean {
  return /otp_expired|expired/i.test(`${code} ${description}`)
}

/** PKCE `code`, a recovery `token_hash`, or an error from the email link. */
export function readRecoveryArrival(input: { search: string; hash: string }): RecoveryArrival {
  const search = paramsFrom(input.search)
  const hash = paramsFrom(input.hash)
  const errorCode = first(search, hash, 'error_code')
  const error = first(search, hash, 'error')
  const description = first(search, hash, 'error_description').replace(/\+/g, ' ')
  if (error || errorCode || description) {
    const expired = looksExpired(errorCode, description)
    return { kind: 'error', expired, message: expired ? EXPIRED : INVALID }
  }
  const code = first(search, hash, 'code')
  if (code) return { kind: 'code', code }
  const tokenHash = first(search, hash, 'token_hash')
  const type = first(search, hash, 'type').toLowerCase()
  if (tokenHash && (type === 'recovery' || type === '')) return { kind: 'otp', tokenHash }
  return { kind: 'missing' }
}

/** Workbox matches pathname + search. The denylist is checked first. */
export const resetNavigateDenylist: RegExp[] = [
  /^\/welcome-horses\.mp4(?:\?.*)?$/,
  /^\/version\.json(?:\?.*)?$/,
]

export const resetNavigateAllowlist: RegExp[] = [/^\/.*$/]

export function navigationServesAppShell(pathnameAndSearch: string): boolean {
  if (resetNavigateDenylist.some((rule) => rule.test(pathnameAndSearch))) return false
  return resetNavigateAllowlist.some((rule) => rule.test(pathnameAndSearch))
}
