import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { optionalEmailProblem, ownerSignupError, passwordProblem, usernameProblem } from './ownerAccount'

describe('create account', () => {
  it('lets a username with no email create an account and sign back in', () => {
    expect(usernameProblem('Leah Smith')).toBe("Usernames can't have spaces. Try leahsmith.")
    expect(usernameProblem('leahsmith')).toBeNull()
    expect(passwordProblem('long-enough', 'ask')).toBeNull()
    expect(optionalEmailProblem('')).toBeNull()
    expect(ownerSignupError({ username: 'leahsmith', password: 'long-enough', email: '' })).toBeNull()
    expect(ownerSignupError({ username: 'Leah Smith', password: 'long-enough', email: '' })).toMatch(/spaces/)
  })

  it('asks for a username, keeps email optional, and has no invite code box', () => {
    const signIn = readFileSync(new URL('../screens/SignIn.tsx', import.meta.url), 'utf8')
    const form = signIn.slice(signIn.indexOf('const form'))
    const username = form.indexOf("'Username'")
    const email = form.indexOf('Email (for password reset)')
    const password = form.indexOf('<span>Password</span>')
    const create = form.indexOf("'Create account'")
    const already = form.indexOf('I already have an account')
    const later = form.slice(already).indexOf('Not now')
    expect(username).toBeGreaterThan(-1)
    expect(username).toBeLessThan(email)
    expect(email).toBeLessThan(password)
    expect(password).toBeLessThan(create)
    expect(create).toBeLessThan(already)
    expect(later).toBeGreaterThan(0)
    expect(signIn).toContain('signUpOwner')
    expect(signIn).not.toContain('signUp(')
    expect(signIn).not.toMatch(/invite code/i)
    expect(signIn).not.toContain('acceptInvite')
    expect(signIn).not.toContain('lookupInvite')
    expect(signIn).not.toContain('joinCode')
    expect(signIn).not.toContain('codeLocked')
    expect(signIn).toContain('resolveOwnerUsername')
    expect(signIn).toContain('Email or username')
    expect(signIn).toContain("you'll get a recovery code to save")
  })
})
