import { isDeliverableEmail } from './ownerAccount.ts'

/** 32 symbols. No 0, O, 1, or I, so a written code is readable. 12 symbols is 60 bits. */
export const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export const RECOVERY_ATTEMPT_LIMIT = 5
export const RECOVERY_WINDOW_MS = 60 * 60 * 1000
export const RECOVERY_BCRYPT_ROUNDS = 10

export const SUPPORT_EMAIL = 'hello@didyoufeed.com'

export const RECOVERY_GENERIC_ERROR = 'That username or recovery code is not right.'
export const RECOVERY_LOCKOUT_ERROR = 'Too many tries. Wait an hour and try again.'

const CODE_GROUPS = [4, 4, 4] as const

export function generateRecoveryCode(bytes: Uint8Array): string {
  if (bytes.length < 8) throw new Error('Recovery code needs 8 random bytes.')
  let bits = 0n
  for (let i = 0; i < 8; i++) bits = (bits << 8n) | BigInt(bytes[i] ?? 0)
  bits >>= 4n
  let raw = ''
  for (let i = 11; i >= 0; i--) {
    raw += RECOVERY_ALPHABET[Number((bits >> BigInt(i * 5)) & 31n)]
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`
}

export function normalizeRecoveryCode(value: string): string | null {
  const compact = value.trim().toUpperCase().replace(/[\s-]/g, '')
  if (compact.length !== CODE_GROUPS.reduce((sum, size) => sum + size, 0)) return null
  if ([...compact].some((symbol) => !RECOVERY_ALPHABET.includes(symbol))) return null
  return `${compact.slice(0, 4)}-${compact.slice(4, 8)}-${compact.slice(8)}`
}

/** Prior tries in the last hour. Five already used means the next one waits. */
export function recoveryAttemptStatus(prior: { username: number; ip: number }): 'ok' | 'locked' {
  if (prior.username >= RECOVERY_ATTEMPT_LIMIT || prior.ip >= RECOVERY_ATTEMPT_LIMIT) return 'locked'
  return 'ok'
}

export function recoveryFailureMessage(reason: 'unknown' | 'wrong' | 'locked'): string {
  if (reason === 'locked') return RECOVERY_LOCKOUT_ERROR
  return RECOVERY_GENERIC_ERROR
}

export function recoverySupportMailto(): string {
  const subject = 'Password reset - Did You Feed?'
  const body = 'Please reset my password.\nUsername:\nBarn name:\n'
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

/** Profile shows a recovery code only for a barn owner with no deliverable email. */
export function showRecoveryCode(input: { owner: boolean; email: string | null | undefined }): boolean {
  if (!input.owner || !input.email) return false
  return !isDeliverableEmail(input.email)
}

const HELD_RECOVERY_KEY = 'dyf-held-recovery'

/** A username signup has to show this code before the barn setup screen. */
export function ownerSignupContinuation(input: { realEmail: boolean; recoveryCode: string | null }): 'show-code' | 'sign-in' | 'missing-code' {
  if (input.recoveryCode?.trim()) return 'show-code'
  if (input.realEmail) return 'sign-in'
  return 'missing-code'
}

export function readIssuedRecoveryCode(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null
  const row = data as { recoveryCode?: unknown; data?: { recoveryCode?: unknown } }
  const code = typeof row.recoveryCode === 'string' ? row.recoveryCode : row.data?.recoveryCode
  return typeof code === 'string' && code.trim() ? code.trim() : null
}

export function holdRecoveryCode(code: string): void {
  try {
    sessionStorage.setItem(HELD_RECOVERY_KEY, code)
  } catch {
    // The sign-up screen still has the code in memory for this visit.
  }
  window.dispatchEvent(new Event('dyf-recovery-hold'))
}

export function readHeldRecoveryCode(): string | null {
  try {
    const code = sessionStorage.getItem(HELD_RECOVERY_KEY)
    return code?.trim() ? code : null
  } catch {
    return null
  }
}

export function clearHeldRecoveryCode(): void {
  try {
    sessionStorage.removeItem(HELD_RECOVERY_KEY)
  } catch {
    // The code screen is already leaving.
  }
  window.dispatchEvent(new Event('dyf-recovery-hold'))
}
