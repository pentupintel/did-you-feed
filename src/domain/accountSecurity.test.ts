import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  ASK_OWNER_RESET,
  RESET_NO_EMAIL,
  changePasswordProblem,
  needsRecoveryEmail,
  passwordChangeFailure,
  readResetRequestStatus,
  recoveryEmailProblem,
} from './accountSecurity'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('change password', () => {
  it('needs 8 characters and a matching confirm', () => {
    expect(changePasswordProblem({ password: 'short', confirm: 'short' })).toBe('Use at least 8 characters.')
    expect(changePasswordProblem({ password: 'longenough', confirm: 'longenougH' })).toBe("Those passwords don't match.")
    expect(changePasswordProblem({ password: 'longenough', confirm: 'longenough' })).toBeNull()
  })

  it('asks for the current password only when Supabase wants a recent sign-in', () => {
    expect(passwordChangeFailure({ code: 'reauthentication_needed', message: 'Password update requires reauthentication' }).kind).toBe('reauth')
    expect(passwordChangeFailure({ code: 'reauthentication_not_valid' }).kind).toBe('reauth')
    expect(passwordChangeFailure({ code: 'same_password' }).kind).toBe('same')
    expect(passwordChangeFailure({ code: 'weak_password' }).kind).toBe('weak')
    expect(passwordChangeFailure({ code: 'unexpected_failure', message: 'boom' }).kind).toBe('other')
  })

  it('is a sheet with Back for every signed-in role, and clears the first-sign-in prompt', () => {
    const sheets = read('../screens/AccountSheets.tsx')
    const profile = read('../screens/Profile.tsx')
    const remote = read('../data/remote.ts')
    expect(sheets).toContain('<Sheet title="Change password"')
    expect(sheets).toContain('Confirm new password')
    expect(sheets).toContain('Show password')
    expect(profile).toContain('Change password')
    expect(profile.slice(profile.indexOf('Change password') - 200, profile.indexOf('Change password'))).not.toMatch(/managesBarn|role ===/)
    expect(remote).toContain('supabase.auth.updateUser({ password: input.password })')
    expect(remote).toContain("rpc('settle_family_password')")
  })
})

describe('recovery email', () => {
  it('is for usernames whose sign-in address nobody can read', () => {
    expect(needsRecoveryEmail('keegan.ab12cd34@users.didyoufeed.com')).toBe(true)
    expect(needsRecoveryEmail('caroline@users.didyoufeed.invalid')).toBe(true)
    expect(needsRecoveryEmail('caroline@barn.com')).toBe(false)
    expect(needsRecoveryEmail(null)).toBe(false)
  })

  it('rejects mail that is blank, malformed, or one of our own addresses', () => {
    expect(recoveryEmailProblem('')).toBe('Type your email.')
    expect(recoveryEmailProblem('nope')).toBe('That email does not look right.')
    expect(recoveryEmailProblem('x@users.didyoufeed.com')).toBe('That email does not look right.')
    expect(recoveryEmailProblem('rae@home.com')).toBeNull()
  })

  it('is saved apart from the sign-in address and never readable by the app', () => {
    const sql = read('../../supabase/migrations/20261212030000_recovery_email.sql')
    const remote = read('../data/remote.ts')
    expect(sql).toContain('enable row level security')
    expect(sql).toContain('revoke all on public.login_recovery_emails from anon, authenticated')
    expect(sql).not.toMatch(/create policy/i)
    expect(sql).toContain('auth.uid()')
    expect(sql).not.toMatch(/update auth\.users/i)
    expect(remote).toContain("rpc('set_my_recovery_email'")
    expect(remote).not.toContain("from('login_recovery_emails')")
  })
})

describe('forgot password', () => {
  it('reads only sent, unavailable or none, and says to ask the owner', () => {
    expect(readResetRequestStatus({ status: 'sent' })).toBe('sent')
    expect(readResetRequestStatus({ status: 'unavailable' })).toBe('unavailable')
    expect(readResetRequestStatus({ status: 'who knows', email: 'a@b.com' })).toBe('none')
    expect(readResetRequestStatus(null)).toBe('none')
    expect(ASK_OWNER_RESET).toBe('Ask your barn owner to reset it from Access.')
    expect(RESET_NO_EMAIL).toContain(ASK_OWNER_RESET)
    expect(RESET_NO_EMAIL.toLowerCase()).not.toContain('family')
  })

  it('never returns or logs the address, and skips Supabase mail', () => {
    const fn = read('../../supabase/functions/request-password-reset/index.ts')
    const config = read('../../supabase/config.toml')
    const answers = fn.slice(fn.indexOf('const answer ='), fn.indexOf('let body'))
    expect(answers).toContain("json(req, 200, { status })")
    expect(fn).not.toMatch(/console\.(log|error)/)
    expect(fn).not.toContain('resetPasswordForEmail')
    expect(fn).toContain('generateLink')
    expect(fn).toContain('priorRecoveryAttempts')
    expect(config).toContain('[functions.request-password-reset]')
  })

  it('tries the saved email first, and the screen after it keeps the owner hint', () => {
    const signIn = read('../screens/SignIn.tsx')
    const send = signIn.slice(signIn.indexOf('async function sendReset'), signIn.indexOf('async function submitRecovery'))
    expect(send.indexOf('requestPasswordReset(login)')).toBeLessThan(send.indexOf('resolveFamilyUsername'))
    expect(send).toContain('RESET_NO_EMAIL')
  })
})

describe('login created note', () => {
  it('points helpers to Profile for a password change and an email', () => {
    const ui = read('../screens/AddLogin.tsx')
    expect(ui).toContain('They can change their password and add an email in Profile.')
    expect(ui).not.toContain('offers a page to choose')
  })
})
