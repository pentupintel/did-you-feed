const USERNAME = /^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/

/** Not a mailbox. Auth still needs an address, and nothing is sent here. */
export const OWNER_EMAIL_HOST = 'users.didyoufeed.invalid'

export function normalizeOwnerUsername(value: string): string | null {
  const clean = value.trim().toLowerCase()
  if (!USERNAME.test(clean)) return null
  return clean
}

export function ownerUsernameEmail(username: string): string {
  return `${username.trim().toLowerCase()}@${OWNER_EMAIL_HOST}`
}

export function isInternalAccountEmail(value: string | null | undefined): boolean {
  if (!value) return false
  const clean = value.trim().toLowerCase()
  return clean.endsWith(`@${OWNER_EMAIL_HOST}`) || clean.endsWith('@users.didyoufeed.com')
}

export function usernameFromAccountEmail(value: string | null | undefined): string | null {
  if (!isInternalAccountEmail(value)) return null
  const local = value?.trim().toLowerCase().split('@')[0] ?? ''
  return local || null
}

/** A real mailbox. Internal auth addresses are never shown. */
export function visibleAccountEmail(value: string | null | undefined): string | null {
  if (!value || isInternalAccountEmail(value)) return null
  const clean = value.trim()
  return clean || null
}

function usableName(value: string | null | undefined): string {
  const clean = value?.trim() ?? ''
  if (!clean || clean.toLowerCase() === 'owner') return ''
  return clean
}

/** What Profile shows in Your name. A people-row first name wins over a username stored in settings. */
export function profileDisplayName(input: { peopleName?: string | null; settingsName?: string | null; username?: string | null }): string {
  const people = usableName(input.peopleName)
  const settings = usableName(input.settingsName)
  const username = input.username?.trim().toLowerCase() || ''
  if (people && people.toLowerCase() !== username) return people
  if (settings && settings.toLowerCase() !== username) return settings
  return people || settings || input.username?.trim() || ''
}

/**
 * Subtitle on a chore-name label.
 * "You" is only the signed-in person. The owner label is "You" for the owner.
 * A helper has no automatic label, so theirs says "You" only when a label matches their account name.
 */
export function nameListTag(input: {
  personName: string
  personRole: 'owner' | 'helper'
  viewerRole: 'owner' | 'helper' | 'sitter' | null | undefined
  viewerUserId: string | null
  members: { userId?: string | null; name?: string | null; role?: string | null; removedAt?: string | null }[]
}): 'You' | 'Helper' | '' {
  const person = input.personName.trim().toLowerCase()
  const mine = input.members.find((member) => !member.removedAt && member.userId && member.userId === input.viewerUserId)
  const myName = mine?.name?.trim().toLowerCase() || ''
  const samePerson = Boolean(myName && person && myName === person && (mine?.role ?? 'helper') === input.personRole)
  if (samePerson) return 'You'
  const viewerIsOwner = (input.viewerRole ?? 'owner') === 'owner'
  if (input.personRole === 'owner' && viewerIsOwner) return 'You'
  if (input.personRole === 'helper') return 'Helper'
  return ''
}

/** A barn list row. The owner uses the same name as Your name. Helpers keep their own name. */
export function memberDisplayName(input: {
  memberName: string
  role?: string | null
  peopleName?: string | null
  settingsName?: string | null
  username?: string | null
}): string {
  const stored = input.memberName.trim()
  if (input.role !== 'owner') return stored
  const preferred = profileDisplayName({
    peopleName: input.peopleName,
    settingsName: input.settingsName,
    username: input.username ?? stored,
  })
  return preferred || stored
}

/** Swap a stored username for the profile name inside a sentence. */
export function replaceOwnerUsername(text: string, displayName: string, username?: string | null): string {
  const user = username?.trim()
  const name = displayName.trim()
  if (!text || !user || !name || user.toLowerCase() === name.toLowerCase()) return text
  const escaped = user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return text.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), name)
}

/**
 * The person who just checked a chore off.
 * A helper is their member name. The owner is the profile name.
 * Never the barn owner's name just because they own the barn.
 */
export function completionActorName(input: {
  members: { userId?: string | null; name?: string | null; role?: string | null; removedAt?: string | null }[]
  userId: string | null
  peopleName?: string | null
  settingsName?: string | null
  username?: string | null
  sessionName?: string | null
}): string | null {
  const member = input.members.find((row) => !row.removedAt && row.userId && row.userId === input.userId)
  if (!member) {
    const session = input.sessionName?.trim() || ''
    return session || null
  }
  const name = memberDisplayName({
    memberName: member.name ?? '',
    role: member.role,
    peopleName: input.peopleName,
    settingsName: input.settingsName,
    username: input.username,
  }).trim()
  return name || null
}

/** A saved "who did this" label. A stored username shows as the current profile name. */
export function shownPersonName(stored: string | null | undefined, displayName: string, username?: string | null): string {
  const value = stored?.trim() || ''
  const display = displayName.trim()
  const user = username?.trim() || ''
  if (!value) return display || 'You'
  if (user && display && value.toLowerCase() === user.toLowerCase() && display.toLowerCase() !== user.toLowerCase()) return display
  return value
}

/** The name on a push: the people-row or profile name, then the username. */
export function reporterDisplayName(input: {
  memberName?: string | null
  role?: string | null
  peopleName?: string | null
  profileName?: string | null
  username?: string | null
}): string {
  const username = input.username?.trim() || ''
  const memberName = input.memberName?.trim() || ''
  const profileName = input.profileName?.trim() || ''
  const chosen =
    input.role === 'owner'
      ? profileDisplayName({
          peopleName: input.peopleName,
          settingsName: profileName || memberName,
          username,
        })
      : memberName && memberName.toLowerCase() !== username.toLowerCase()
        ? memberName
        : profileName || memberName || username
  return chosen.trim().split(/\s+/).find(Boolean) ?? ''
}

/** The owner's member row uses the profile first name, not the username. */
export function ownerMemberName(input: { preferred?: string | null; username?: string | null; existing?: string | null }): string {
  const preferred = usableName(input.preferred)
  const username = input.username?.trim() || ''
  const existing = input.existing?.trim() || ''
  if (preferred && preferred.toLowerCase() !== username.toLowerCase()) return preferred
  return existing || preferred || username || 'Owner'
}

/** Name saved on a member row. A helper never falls back to Owner. */
export function linkedAccountName(input: {
  settingsName?: string | null
  metadataName?: string | null
  username?: string | null
  email?: string | null
  helper?: boolean
}): string {
  const settings = usableName(input.settingsName)
  const meta = usableName(input.metadataName)
  const username = input.username?.trim() || usernameFromAccountEmail(input.email) || ''
  if (settings) return settings
  if (meta) return meta
  if (username) return username
  return input.helper ? 'Helper' : 'Owner'
}

/** What Profile shows under Account. Email accounts keep the email. Username accounts do not. */
export function accountSignIn(input: {
  name?: string | null
  email?: string | null
  username?: string | null
}): { line: string; email: string | null } {
  const email = visibleAccountEmail(input.email)
  if (email) return { line: 'Signed in', email }
  const username = input.username?.trim() || usernameFromAccountEmail(input.email) || ''
  const name = usableName(input.name)
  if (name && username) return { line: `Signed in as ${name} (username: ${username})`, email: null }
  if (username) return { line: `Signed in as ${username}`, email: null }
  if (name) return { line: `Signed in as ${name}`, email: null }
  return { line: 'Signed in', email: null }
}

export function visibleLoginLabel(input: { username?: string | null; email?: string | null }): string {
  if (input.username?.trim()) return input.username.trim()
  return visibleAccountEmail(input.email) ?? ''
}

export function isDeliverableEmail(value: string): boolean {
  const clean = value.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return false
  if (clean.endsWith(`@${OWNER_EMAIL_HOST}`)) return false
  if (clean.endsWith('@users.didyoufeed.com')) return false
  return true
}

/** A username they could sign in with, if the typed one only needs spaces or symbols taken out. */
export function suggestedOwnerUsername(value: string): string | null {
  let clean = value.trim().toLowerCase().replace(/\s+/g, '')
  clean = clean.replace(/[^a-z0-9._-]/g, '')
  clean = clean.replace(/^[._-]+/, '').replace(/[._-]+$/, '')
  if (clean.length > 30) clean = clean.slice(0, 30).replace(/[._-]+$/, '')
  if (!USERNAME.test(clean)) return null
  return clean
}

/**
 * Why a username cannot be saved.
 * Capitals and spaces around the name are already accepted: sign-in lowercases and trims.
 * A space or other mark inside the name is not rewritten. The message says what to type instead.
 * An empty name stays quiet until they try to create the account.
 */
export function usernameProblem(value: string, whenEmpty: 'ignore' | 'ask' = 'ignore'): string | null {
  if (!value.trim()) return whenEmpty === 'ask' ? 'Pick a username.' : null
  const lower = value.trim().toLowerCase()
  if (USERNAME.test(lower)) return null
  const suggestion = suggestedOwnerUsername(value)
  if (/\s/.test(value)) {
    return suggestion
      ? `Usernames can't have spaces. Try ${suggestion}.`
      : "Usernames can't have spaces. Use 3 to 30 letters, numbers, dots, or dashes."
  }
  if (/[^a-z0-9._-]/.test(lower)) {
    return suggestion
      ? `Usernames can use letters, numbers, dots, or dashes. Try ${suggestion}.`
      : 'Usernames can use letters, numbers, dots, or dashes.'
  }
  if (lower.length < 3 || lower.length > 30) return 'Use 3 to 30 letters, numbers, dots, or dashes.'
  return 'Start and end with a letter or number.'
}

/** Quiet while the field is empty, unless they tried to submit. */
export function passwordProblem(value: string, whenEmpty: 'ignore' | 'ask' = 'ignore'): string | null {
  if (!value) return whenEmpty === 'ask' ? 'Choose a password. Use at least 8 characters.' : null
  if (value.length < 8) return 'Use at least 8 characters.'
  if (value.length > 72) return 'Use at most 72 characters.'
  return null
}

export function optionalEmailProblem(value: string): string | null {
  if (!value.trim()) return null
  if (!isDeliverableEmail(value)) return 'That email does not look right.'
  return null
}

/** Auth rejected the address. A real email collides on the email; a blank email collides on the username. */
export function ownerSignupTakenMessage(emailProvided: boolean): string {
  return emailProvided
    ? 'That email is already used. Sign in, or leave email blank.'
    : 'That username is already in use.'
}

export function ownerSignupError(input: { username: string; password: string; email: string }): string | null {
  return (
    usernameProblem(input.username, 'ask') ??
    passwordProblem(input.password, 'ask') ??
    optionalEmailProblem(input.email)
  )
}

export type ForgotPasswordPlan =
  | { kind: 'email'; sendTo: string }
  | { kind: 'message'; message: string }
  | { kind: 'recovery' }

/**
 * What Forgot password can do.
 * A family login is still reset by the barn owner, or by email when they have one.
 * An owner with a real email gets the reset email.
 * A username with no deliverable email, and an unknown username, use the recovery code.
 */
export function forgotPasswordPlan(input: {
  login: string
  familyEmail: string | null
  ownerEmail: string | null
}): ForgotPasswordPlan {
  const login = input.login.trim()
  if (isDeliverableEmail(login)) return { kind: 'email', sendTo: login.toLowerCase() }
  if (login.includes('@')) return { kind: 'message', message: 'That email does not look right.' }
  // A helper or sitter with no saved email looks like any other username here. The screen
  // that follows says to ask the barn owner, so this step never confirms the account exists.
  if (input.familyEmail && !isDeliverableEmail(input.familyEmail)) return { kind: 'recovery' }
  if (input.familyEmail && isDeliverableEmail(input.familyEmail)) {
    return { kind: 'email', sendTo: input.familyEmail }
  }
  if (input.ownerEmail && isDeliverableEmail(input.ownerEmail)) {
    return { kind: 'email', sendTo: input.ownerEmail }
  }
  return { kind: 'recovery' }
}
