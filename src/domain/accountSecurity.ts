import { familyPasswordOk } from './familyLogin'
import { isDeliverableEmail, isInternalAccountEmail } from './ownerAccount'

export const PASSWORD_RULE = 'Use at least 8 characters.'
export const ASK_OWNER_RESET = 'Ask your barn owner to reset it from Access.'

/** Form checks for the Change password sheet. Null means it is fine to send. */
export function changePasswordProblem(input: { password: string; confirm: string }): string | null {
  if (!familyPasswordOk(input.password)) return PASSWORD_RULE
  if (input.password !== input.confirm) return "Those passwords don't match."
  return null
}

export type PasswordChangeFailure =
  | { kind: 'reauth'; message: string }
  | { kind: 'same'; message: string }
  | { kind: 'weak'; message: string }
  | { kind: 'other'; message: string }

/**
 * What Supabase says when a password change is refused.
 * `reauthentication_needed` appears only when the project requires a recent sign-in.
 * It is off today, so the sheet asks for the current password only if it comes back.
 */
export function passwordChangeFailure(error: { code?: string | null; message?: string | null }): PasswordChangeFailure {
  const code = (error.code ?? '').toLowerCase()
  const text = (error.message ?? '').toLowerCase()
  if (code.startsWith('reauthentication') || /reauthenticat|current password|recent(ly)? sign/.test(text)) {
    return { kind: 'reauth', message: 'For safety, type your current password to change it.' }
  }
  if (code === 'same_password' || /different from the old|same password/.test(text)) {
    return { kind: 'same', message: 'Pick a password you have not used on this account.' }
  }
  if (code === 'weak_password' || /weak|easy to guess|too short/.test(text)) {
    return { kind: 'weak', message: 'That password is too easy to guess. Try a longer one.' }
  }
  return { kind: 'other', message: 'Could not change the password. Try again.' }
}

/** Only accounts that sign in with a username have an address nobody can read. */
export function needsRecoveryEmail(authEmail: string | null | undefined): boolean {
  return Boolean(authEmail) && isInternalAccountEmail(authEmail)
}

export function recoveryEmailProblem(value: string): string | null {
  const clean = value.trim()
  if (!clean) return 'Type your email.'
  if (clean.length > 254 || !isDeliverableEmail(clean)) return 'That email does not look right.'
  return null
}

/** Shown after a reset request. It never repeats the address. */
export type ResetRequestStatus = 'sent' | 'none' | 'unavailable'

export function readResetRequestStatus(data: unknown): ResetRequestStatus {
  const status = data && typeof data === 'object' && 'status' in data ? (data as { status?: unknown }).status : null
  return status === 'sent' || status === 'unavailable' ? status : 'none'
}

export const RESET_SENT = 'Check your email for a reset link.'
export const RESET_NO_EMAIL = `Helper or sitter? ${ASK_OWNER_RESET} Owners can use their recovery code.`
