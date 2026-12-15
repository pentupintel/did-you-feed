export const OLD_INVITE_LINE = "Invite links aren't used anymore. Ask your barn owner for your username and password."
const KEY = 'dyf-old-invite-link'

/** An old invite link: #/join/CODE, /join/CODE, or ?join=CODE. These never show an invite or join screen. */
export function isOldInviteUrl(input: { pathname: string; search: string; hash: string }): boolean {
  if (/^#\/join(\/|$|\?)/.test(input.hash)) return true
  if (/^\/join(\/|$)/.test(input.pathname)) return true
  const query = new URLSearchParams(input.search.startsWith('?') ? input.search.slice(1) : input.search)
  return query.has('join')
}

/** Signed-out visitors land on the sign-in screen. Signed-in people land on Today. */
export function oldInviteTarget(signedIn: boolean): '#/today' | '#/signin' {
  return signedIn ? '#/today' : '#/signin'
}

export function markOldInviteLink(): void {
  if (typeof sessionStorage === 'undefined') return
  try {
    sessionStorage.setItem(KEY, '1')
  } catch {
    /* private mode */
  }
}

export function readOldInviteLink(): boolean {
  if (typeof sessionStorage === 'undefined') return false
  try {
    return sessionStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function clearOldInviteLink(): void {
  if (typeof sessionStorage === 'undefined') return
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* private mode */
  }
}
