export type EntryScreen = 'sitter' | 'welcome' | 'setup' | 'install' | 'password' | 'app'

/** What to show first. Login comes before barn setup. */
export function entryScreen(input: {
  route: 'sitter' | 'app'
  signedIn: boolean
  onboarded: boolean
  barnId: string | null
  /** A new owner still has to confirm they saved the recovery code. */
  recoveryHold?: boolean
  /** A helper or sitter never creates a barn, even if the barn id write has not landed. */
  role?: 'owner' | 'helper' | 'sitter' | null
  memberBarnId?: string | null
  showInstall?: boolean
  familyPassword?: boolean
}): EntryScreen {
  if (input.route === 'sitter') return 'sitter'
  if (!input.signedIn) return 'welcome'
  const joined = input.role === 'helper' || input.role === 'sitter' || Boolean(input.memberBarnId)
  if (joined) {
    if (input.familyPassword) return 'password'
    if (input.showInstall) return 'install'
    return 'app'
  }
  if (input.recoveryHold && !input.barnId && !input.onboarded) return 'welcome'
  if (input.barnId || input.onboarded) return 'app'
  return 'setup'
}

/** An empty Today right after sign-in is the barn still opening, not a day with no chores. */
export function holdTodayLists(input: { linkPending: boolean; taskCount: number }): boolean {
  return input.linkPending && input.taskCount === 0
}

/** Hold the wordmark until we know this login has no barn. An empty phone is not the first-run screen yet. */
export function holdForBarnLink(input: {
  signedIn: boolean
  onboarded: boolean
  barnId: string | null
  linkPending: boolean
}): boolean {
  if (!input.signedIn) return false
  if (input.barnId || input.onboarded) return false
  return input.linkPending
}

/**
 * Someone who already has a barn opens on Today.
 * A saved Profile hash, the sign-in hash, and a magic-link return are not kept.
 * First-time setup never reaches this; that screen stays the setup flow.
 */
export function hashOnAppOpen(hash: string, existingMember: boolean, holdCalendarDay = false): string {
  if (hash.startsWith('#/sitter/')) return hash
  if (holdCalendarDay && /^#\/calendar\/\d{4}-\d{2}-\d{2}$/.test(hash)) return hash
  if (!existingMember) return hash
  return '#/today'
}
