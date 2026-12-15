import { readFileSync } from 'node:fs'
import { compare, hash } from 'bcryptjs'
import { describe, expect, it } from 'vitest'
import { forgotPasswordPlan } from './ownerAccount'
import {
  RECOVERY_ALPHABET,
  RECOVERY_BCRYPT_ROUNDS,
  RECOVERY_GENERIC_ERROR,
  generateRecoveryCode,
  normalizeRecoveryCode,
  recoveryAttemptStatus,
  recoveryFailureMessage,
  recoverySupportMailto,
  ownerSignupContinuation,
  readIssuedRecoveryCode,
  showRecoveryCode,
} from './recoveryCode'

describe('recovery code', () => {
  it('builds a 60-bit code from unambiguous letters', () => {
    const bytes = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7])
    const code = generateRecoveryCode(bytes)
    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}(?:-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}){2}$/)
    expect(code).not.toMatch(/[01OI]/)
    expect(generateRecoveryCode(bytes)).toBe(code)
    expect(RECOVERY_ALPHABET).toHaveLength(32)
    expect(() => generateRecoveryCode(new Uint8Array(7))).toThrow()
  })

  it('accepts the dashed code and the same letters without dashes', () => {
    expect(normalizeRecoveryCode(' abcd-efgh-jkm2 ')).toBe('ABCD-EFGH-JKM2')
    expect(normalizeRecoveryCode('ABCDEFGHJKM2')).toBe('ABCD-EFGH-JKM2')
    expect(normalizeRecoveryCode('ABCD-EFGH-JKM0')).toBeNull()
    expect(normalizeRecoveryCode('ABCD-EFGH')).toBeNull()
  })

  it('stores a bcrypt hash and only the same code matches', async () => {
    const code = 'ABCD-EFGH-JKM2'
    const hashed = await hash(code, RECOVERY_BCRYPT_ROUNDS)
    expect(hashed.startsWith('$2')).toBe(true)
    expect(hashed.includes(code)).toBe(false)
    expect(await compare(code, hashed)).toBe(true)
    expect(await compare('ABCD-EFGH-JKM3', hashed)).toBe(false)
  })

  it('locks after five tries for the username or the address', () => {
    expect(recoveryAttemptStatus({ username: 4, ip: 4 })).toBe('ok')
    expect(recoveryAttemptStatus({ username: 5, ip: 0 })).toBe('locked')
    expect(recoveryAttemptStatus({ username: 0, ip: 5 })).toBe('locked')
  })

  it('uses one error for an unknown username and a wrong code', () => {
    expect(recoveryFailureMessage('unknown')).toBe(RECOVERY_GENERIC_ERROR)
    expect(recoveryFailureMessage('wrong')).toBe(recoveryFailureMessage('unknown'))
    expect(recoveryFailureMessage('locked')).not.toBe(RECOVERY_GENERIC_ERROR)
  })

  it('links lost codes to support with the username and barn name', () => {
    const link = recoverySupportMailto()
    const text = decodeURIComponent(link)
    expect(link.startsWith('mailto:hello@didyoufeed.com?')).toBe(true)
    expect(text).toContain('Password reset - Did You Feed?')
    expect(text).toContain('Username:')
    expect(text).toContain('Barn name:')
  })

  it('shows the recovery code before sign-in, and lets Profile make another', () => {
    expect(ownerSignupContinuation({ realEmail: false, recoveryCode: 'K7NP-4RHW-M3QX' })).toBe('show-code')
    expect(ownerSignupContinuation({ realEmail: true, recoveryCode: null })).toBe('sign-in')
    expect(ownerSignupContinuation({ realEmail: false, recoveryCode: null })).toBe('missing-code')
    expect(readIssuedRecoveryCode({ ok: true, recoveryCode: 'K7NP-4RHW-M3QX' })).toBe('K7NP-4RHW-M3QX')
    expect(readIssuedRecoveryCode({ data: { recoveryCode: 'K7NP-4RHW-M3QX' } })).toBe('K7NP-4RHW-M3QX')
    expect(readIssuedRecoveryCode({ ok: true })).toBeNull()
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    const signup = remote.slice(remote.indexOf('export async function signUpOwner'), remote.indexOf('let pendingOwnerSignIn'))
    expect(signup.indexOf("next === 'show-code'")).toBeLessThan(signup.indexOf('signInWithPassword'))
    expect(remote).toContain('finishOwnerSignIn')
  })

  it('shows the Profile code only for an owner with no email', () => {
    expect(showRecoveryCode({ owner: true, email: 'caroline@users.didyoufeed.invalid' })).toBe(true)
    expect(showRecoveryCode({ owner: true, email: 'caroline@barn.com' })).toBe(false)
    expect(showRecoveryCode({ owner: true, email: null })).toBe(false)
    expect(showRecoveryCode({ owner: false, email: 'keegan.abc@users.didyoufeed.com' })).toBe(false)
  })

  it('keeps an unknown username on the code path and an email on the reset email', () => {
    expect(forgotPasswordPlan({ login: 'missing', familyEmail: null, ownerEmail: null }).kind).toBe('recovery')
    expect(forgotPasswordPlan({ login: 'owner@barn.com', familyEmail: null, ownerEmail: null }).kind).toBe('email')
  })
})

describe('recovery code wiring', () => {
  it('hides the code from email owners and denies the table to the app', () => {
    const signIn = readFileSync(new URL('../screens/SignIn.tsx', import.meta.url), 'utf8')
    const recoveryUi = readFileSync(new URL('../ui/RecoveryCode.tsx', import.meta.url), 'utf8')
    const profile = readFileSync(new URL('../screens/Profile.tsx', import.meta.url), 'utf8')
    const reset = readFileSync(new URL('../../supabase/functions/reset-with-recovery-code/index.ts', import.meta.url), 'utf8')
    const shared = readFileSync(new URL('../../supabase/functions/_shared/recoveryCode.ts', import.meta.url), 'utf8')
    const signup = readFileSync(new URL('../../supabase/functions/owner-signup/index.ts', import.meta.url), 'utf8')
    const sql = readFileSync(new URL('../../supabase/migrations/20261205140000_recovery_codes.sql', import.meta.url), 'utf8')
    expect(signIn).not.toContain("Without it, a forgotten password can't be reset.")
    expect(recoveryUi).toContain('Email or username')
    expect(recoveryUi).toContain('If you forgot your code, email us for a password reset')
    expect(recoveryUi).toContain('I saved it')
    expect(profile).toContain('showRecoveryCode')
    expect(recoveryUi).toContain('Make a new code')
    expect(reset).toContain('RECOVERY_GENERIC_ERROR')
    expect(reset).not.toContain('console.log')
    expect(shared).toContain('RECOVERY_ATTEMPT_LIMIT')
    expect(shared).toContain('RECOVERY_BCRYPT_ROUNDS')
    expect(signup).toContain('issueRecoveryCode')
    expect(sql).toContain('enable row level security')
    expect(sql).toContain('force row level security')
    expect(sql).toContain('revoke all on table public.recovery_codes from anon')
    expect(sql).toContain('revoke all on table public.recovery_attempts from anon')
    expect(sql.toLowerCase()).not.toContain('create policy')
    const script = readFileSync(new URL('../../scripts/support-reset.mjs', import.meta.url), 'utf8')
    expect(script).toContain(RECOVERY_ALPHABET)
    expect(script).toContain('hash(code, 10)')
    expect(script).toContain('SUPABASE_SERVICE_ROLE_KEY')
  })
})
