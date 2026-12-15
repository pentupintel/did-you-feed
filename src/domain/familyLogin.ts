const USERNAME = /^[a-z0-9](?:[a-z0-9._-]{0,30}[a-z0-9])?$/

export function normalizeFamilyLogin(value: string): { kind: 'email' | 'username'; value: string } | null {
  const clean = value.trim().toLowerCase()
  if (!clean || clean.length > 80) return null
  if (clean.includes('@')) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return null
    if (clean.endsWith('@users.didyoufeed.com')) return null
    return { kind: 'email', value: clean }
  }
  if (!USERNAME.test(clean) || clean.length < 2) return null
  return { kind: 'username', value: clean }
}

/** Stable suffix so keegan at two barns cannot share one inbox. Never shown in the app. */
export function barnShort(barnId: string): string {
  return barnId.replace(/-/g, '').slice(0, 8).toLowerCase()
}

export function familyUsernameEmail(username: string, barnId: string): string {
  return `${username.trim().toLowerCase()}.${barnShort(barnId)}@users.didyoufeed.com`
}

/** One address per login. The tail is random, so a removed username can be made again without a clash. */
export function familyLoginEmail(username: string, suffix: string): string {
  return `${username.trim().toLowerCase()}.${suffix.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}@users.didyoufeed.com`
}

export const USERNAME_TAKEN = 'That username is taken, try another.'

export function usernameTakenMessage(suggestion?: string | null): string {
  return suggestion ? `${USERNAME_TAKEN} How about ${suggestion}?` : USERNAME_TAKEN
}

/** The first free names to offer when a username is taken. The caller checks them against both login lists. */
export function usernameCandidates(base: string): string[] {
  const clean = base.trim().toLowerCase()
  const out: string[] = []
  for (let n = 2; n <= 9; n += 1) {
    const next = `${clean.slice(0, 29)}${n}`
    if (USERNAME.test(next)) out.push(next)
  }
  return out
}

export function pickSuggestion(base: string, taken: Iterable<string>): string | null {
  const used = new Set(Array.from(taken, (name) => name.toLowerCase()))
  return usernameCandidates(base).find((name) => !used.has(name)) ?? null
}

export function familyPasswordOk(password: string): boolean {
  return password.length >= 8 && password.length <= 72
}

/** A saved login is success even if the transport also reported an error. A 409 is the duplicate message. */
export function familySaveResult(input: {
  data: unknown
  status: number | null
  errorMessage: string | null
}): { ok: true } | { ok: false; message: string } {
  if (input.data && typeof input.data === 'object' && (input.data as { ok?: unknown }).ok === true) {
    const err = (input.data as { error?: unknown }).error
    if (typeof err !== 'string' || !err.trim()) return { ok: true }
  }
  if (input.status === 409 || input.errorMessage === 'That login is already in use.') {
    const named = input.errorMessage?.trim()
    return { ok: false, message: named && named !== 'That login is already in use.' ? named : USERNAME_TAKEN }
  }
  if (input.errorMessage?.trim()) return { ok: false, message: input.errorMessage.trim() }
  return { ok: false, message: 'Could not save that login.' }
}

export function familyLoginError(input: { name: string; login: string; password: string }): string | null {
  if (!input.name.trim()) return 'Add their name.'
  if (input.name.trim().length > 80) return 'That name is too long.'
  if (!normalizeFamilyLogin(input.login)) return 'Use an email, or a username like keegan.'
  if (!familyPasswordOk(input.password)) return 'Use at least 8 characters.'
  return null
}

/** The add-a-login form takes a username only. */
export function usernameLoginError(input: { name: string; username: string; password: string }): string | null {
  if (!input.name.trim()) return 'Add their name.'
  if (input.name.trim().length > 80) return 'That name is too long.'
  const clean = input.username.trim().toLowerCase()
  if (clean.includes('@') || !USERNAME.test(clean) || clean.length < 2) return 'Use letters, numbers, dots or dashes, like keegan.'
  if (!familyPasswordOk(input.password)) return 'Use at least 8 characters.'
  return null
}
