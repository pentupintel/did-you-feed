import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('auth screens scroll above the Safari toolbar', () => {
  const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
  const signIn = readFileSync(new URL('../screens/SignIn.tsx', import.meta.url), 'utf8')
  const setup = readFileSync(new URL('../screens/Onboarding.tsx', import.meta.url), 'utf8')
  const family = readFileSync(new URL('../screens/FamilyPassword.tsx', import.meta.url), 'utf8')
  const recovery = readFileSync(new URL('../ui/RecoveryCode.tsx', import.meta.url), 'utf8')

  it('lets the account pages scroll and pads for the browser bar', () => {
    expect(css).toContain('html:has(main.ob:not(.welcome))')
    expect(css).toContain('min-height: 100dvh')
    expect(css).toContain('overflow: auto')
    expect(css).toContain('env(safe-area-inset-bottom, 0px) + 96px')
    expect(css).not.toContain('100lvh')
  })

  it('submits create account, sign in, setup, and password screens with Enter', () => {
    expect(signIn).toContain('<form')
    expect(signIn).toContain('type="submit"')
    expect(signIn).toContain('Create account')
    const create = signIn.indexOf('Create account')
    const already = signIn.indexOf('I already have an account')
    expect(signIn).not.toContain('Invite code')
    expect(create).toBeGreaterThan(-1)
    expect(create).toBeLessThan(already)
    expect(signIn).not.toContain('ownerSignupError')
    expect(setup).toContain('<form')
    expect(setup).toContain('type="submit"')
    expect(family).toContain('<form')
    expect(family).toContain('type="submit"')
    expect(recovery).toContain('<form')
    expect(recovery).toContain('type="submit"')
  })
})
