import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  isPasswordResetPath,
  navigationServesAppShell,
  passwordResetRedirect,
  readRecoveryArrival,
} from './passwordReset'

describe('password reset links', () => {
  it('sends the email back to this site’s reset screen', () => {
    expect(passwordResetRedirect('https://app.didyoufeed.com')).toBe('https://app.didyoufeed.com/reset-password')
    expect(passwordResetRedirect('http://127.0.0.1:43123/')).toBe('http://127.0.0.1:43123/reset-password')
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    expect(remote).toContain('passwordResetRedirect(window.location.origin)')
    expect(remote).toContain('redirectTo')
  })

  it('reads a PKCE code, a recovery token hash, and an expired link', () => {
    expect(readRecoveryArrival({ search: '?code=pkce-code', hash: '' })).toEqual({ kind: 'code', code: 'pkce-code' })
    expect(readRecoveryArrival({ search: '?token_hash=abc&type=recovery', hash: '' })).toEqual({ kind: 'otp', tokenHash: 'abc' })
    expect(readRecoveryArrival({ search: '', hash: '#token_hash=from-hash&type=recovery' })).toEqual({
      kind: 'otp',
      tokenHash: 'from-hash',
    })
    const expired = readRecoveryArrival({ search: '?error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', hash: '' })
    expect(expired.kind).toBe('error')
    if (expired.kind === 'error') {
      expect(expired.expired).toBe(true)
      expect(expired.message).toMatch(/expired/)
    }
    expect(readRecoveryArrival({ search: '?error=access_denied&error_description=bad', hash: '' }).kind).toBe('error')
    expect(readRecoveryArrival({ search: '', hash: '' })).toEqual({ kind: 'missing' })
    expect(isPasswordResetPath('/reset-password')).toBe(true)
    expect(isPasswordResetPath('/reset-password/')).toBe(true)
    expect(isPasswordResetPath('/today')).toBe(false)
  })

  it('keeps the reset query string on the app shell', () => {
    expect(navigationServesAppShell('/reset-password?code=abc.def')).toBe(true)
    expect(navigationServesAppShell('/reset-password?token_hash=abc&type=recovery')).toBe(true)
    expect(navigationServesAppShell('/reset-password?error_code=otp_expired')).toBe(true)
    expect(navigationServesAppShell('/welcome-horses.mp4?v=4')).toBe(false)
    expect(navigationServesAppShell('/version.json?t=1')).toBe(false)
    const vite = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8')
    expect(vite).toContain('resetNavigateAllowlist')
    expect(vite).toContain('resetNavigateDenylist')
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
    expect(app).toContain('isPasswordResetPath')
    expect(app).toContain('<ResetPassword')
    const screen = readFileSync(new URL('../screens/ResetPassword.tsx', import.meta.url), 'utf8')
    expect(screen).toContain('exchangeCodeForSession')
    expect(screen).toContain('verifyOtp')
    expect(screen).toContain('updateUser')
    expect(screen).toContain('New password')
    expect(screen).toContain('Confirm new password')
    expect(screen).toContain('At least 8 characters.')
    expect(screen).toContain('Password updated.')
    expect(screen).toContain('<BackButton')
    expect(screen).toContain('Send a new link')
  })
})
