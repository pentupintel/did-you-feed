import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { accountSignIn, forgotPasswordPlan, isDeliverableEmail, linkedAccountName, memberDisplayName, nameListTag, normalizeOwnerUsername, optionalEmailProblem, ownerMemberName, ownerSignupError, ownerSignupTakenMessage, ownerUsernameEmail, passwordProblem, profileDisplayName, replaceOwnerUsername, reporterDisplayName, completionActorName, shownPersonName, suggestedOwnerUsername, usernameProblem, visibleLoginLabel } from './ownerAccount'

describe('owner username', () => {
  it('accepts a short name and maps it to an address that is never mailed', () => {
    expect(normalizeOwnerUsername(' Caroline ')).toBe('caroline')
    expect(normalizeOwnerUsername('ab')).toBeNull()
    expect(normalizeOwnerUsername('a'.repeat(31))).toBeNull()
    expect(normalizeOwnerUsername('has space')).toBeNull()
    expect(ownerUsernameEmail('caroline')).toBe('caroline@users.didyoufeed.invalid')
    expect(isDeliverableEmail('caroline@users.didyoufeed.invalid')).toBe(false)
    expect(isDeliverableEmail('c@barn.com')).toBe(true)
  })

  it('tells Stone Creek Ridge about the space, and leaves a 9-character password alone', () => {
    expect(normalizeOwnerUsername('Stone Creek Ridge')).toBeNull()
    expect(suggestedOwnerUsername('Stone Creek Ridge')).toBe('stonecreekridge')
    expect(usernameProblem('Stone Creek Ridge')).toBe("Usernames can't have spaces. Try stonecreekridge.")
    expect(passwordProblem('123456789')).toBeNull()
    expect(optionalEmailProblem('leah@stonecreek.com')).toBeNull()
    expect(
      ownerSignupError({ username: 'Stone Creek Ridge', password: '123456789', email: 'leah@stonecreek.com' }),
    ).toBe("Usernames can't have spaces. Try stonecreekridge.")
  })

  it('explains each username and password rule as soon as the field is wrong', () => {
    expect(usernameProblem('')).toBeNull()
    expect(usernameProblem('', 'ask')).toBe('Pick a username.')
    expect(usernameProblem('StoneCreekRidge')).toBeNull()
    expect(normalizeOwnerUsername('StoneCreekRidge')).toBe('stonecreekridge')
    expect(usernameProblem('ab')).toMatch(/3 to 30/)
    expect(usernameProblem('stone!')).toMatch(/letters, numbers/)
    expect(usernameProblem('.stone')).toMatch(/letter or number/)
    expect(passwordProblem('')).toBeNull()
    expect(passwordProblem('', 'ask')).toMatch(/8/)
    expect(passwordProblem('short')).toMatch(/8/)
    expect(passwordProblem('x'.repeat(73))).toMatch(/72/)
    expect(optionalEmailProblem('')).toBeNull()
    expect(optionalEmailProblem('not-an-email')).toMatch(/email/i)
  })

  it('keeps email optional at sign-up', () => {
    expect(ownerSignupError({ username: 'caroline', password: 'long-enough', email: '' })).toBeNull()
    expect(ownerSignupError({ username: 'caroline', password: 'short', email: '' })).toMatch(/8/)
    expect(ownerSignupError({ username: 'caroline', password: 'long-enough', email: 'not-an-email' })).toMatch(/email/i)
    expect(ownerSignupTakenMessage(true)).toBe('That email is already used. Sign in, or leave email blank.')
    expect(ownerSignupTakenMessage(false)).toBe('That username is already in use.')
  })

  it('sends a reset email when there is an inbox, and a recovery code when there is not', () => {
    expect(forgotPasswordPlan({ login: 'c@barn.com', familyEmail: null, ownerEmail: null })).toEqual({
      kind: 'email',
      sendTo: 'c@barn.com',
    })
    expect(
      forgotPasswordPlan({ login: 'caroline', familyEmail: null, ownerEmail: 'caroline@barn.com' }),
    ).toEqual({ kind: 'email', sendTo: 'caroline@barn.com' })
    expect(
      forgotPasswordPlan({ login: 'caroline', familyEmail: null, ownerEmail: 'caroline@users.didyoufeed.invalid' }),
    ).toEqual({ kind: 'recovery' })
    expect(forgotPasswordPlan({ login: 'nobody', familyEmail: null, ownerEmail: null })).toEqual({ kind: 'recovery' })
    expect(
      forgotPasswordPlan({ login: 'keegan', familyEmail: 'keegan.abc@users.didyoufeed.com', ownerEmail: null }).kind,
    ).toBe('recovery')
  })
})

describe('invite name and signed-in label', () => {
  it('keeps a helper off the Owner fallback and hides the internal mailbox', () => {
    expect(
      linkedAccountName({
        settingsName: 'Owner',
        metadataName: 'Jimmie French',
        username: 'jimmiefrench',
        email: 'jimmiefrench@users.didyoufeed.invalid',
        helper: true,
      }),
    ).toBe('Jimmie French')
    expect(
      linkedAccountName({
        settingsName: 'Owner',
        email: 'jimmiefrench@users.didyoufeed.invalid',
        helper: true,
      }),
    ).toBe('jimmiefrench')
    expect(linkedAccountName({ settingsName: '', helper: false })).toBe('Owner')
    expect(linkedAccountName({ settingsName: 'Caroline', helper: true })).toBe('Caroline')
    expect(ownerMemberName({ preferred: 'Janet', username: 'janetsmith26', existing: 'janetsmith26' })).toBe('Janet')
    expect(profileDisplayName({ peopleName: 'Janet', settingsName: 'janetsmith26', username: 'janetsmith26' })).toBe('Janet')
    expect(
      memberDisplayName({
        memberName: 'janetsmith26',
        role: 'owner',
        peopleName: 'Janet',
        settingsName: 'janetsmith26',
        username: 'janetsmith26',
      }),
    ).toBe('Janet')
    expect(memberDisplayName({ memberName: 'John', role: 'helper', peopleName: 'Janet', username: 'janetsmith26' })).toBe('John')
    const members = [
      { userId: 'janet', name: 'Janet', role: 'owner', removedAt: null },
      { userId: 'john', name: 'John', role: 'helper', removedAt: null },
    ]
    expect(nameListTag({ personName: 'Janet', personRole: 'owner', viewerRole: 'helper', viewerUserId: 'john', members })).toBe('')
    expect(nameListTag({ personName: 'Sam', personRole: 'helper', viewerRole: 'helper', viewerUserId: 'john', members })).toBe('Helper')
    expect(nameListTag({ personName: 'John', personRole: 'helper', viewerRole: 'helper', viewerUserId: 'john', members })).toBe('You')
    expect(nameListTag({ personName: 'Janet', personRole: 'owner', viewerRole: 'owner', viewerUserId: 'janet', members })).toBe('You')
    expect(nameListTag({ personName: 'Janet', personRole: 'owner', viewerRole: 'owner', viewerUserId: null, members: [] })).toBe('You')
    const setup = readFileSync(new URL('../screens/BarnSetup.tsx', import.meta.url), 'utf8')
    // Build 115: the Names label list is gone from Setup. nameListTag itself is unchanged.
    expect(setup).not.toContain('nameListTag')
    expect(setup).not.toContain('These are labels for who checked a chore')
    expect(setup).not.toContain('Add a name')
    expect(setup).not.toContain("item.role === 'owner' ? 'You'")
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    const schedule = readFileSync(new URL('../ui/FeedingSchedule.tsx', import.meta.url), 'utf8')
    expect(schedule).toContain('className="pill-row"')
    expect(css).toContain('.pill-row > .icon-btn')
    expect(css).toContain('.chip-row .field { flex: 1 1 auto;')
    expect(memberDisplayName({ memberName: 'Susan', role: 'helper' })).toBe('Susan')
    expect(completionActorName({
      members: [
        { userId: 'janet', name: 'Janet', role: 'owner', removedAt: null },
        { userId: 'cooper', name: 'Cooper', role: 'helper', removedAt: null },
      ],
      userId: 'cooper',
      peopleName: 'Janet',
      settingsName: 'Janet',
      username: 'cooper',
    })).toBe('Cooper')
    expect(completionActorName({
      members: [{ userId: 'janet', name: 'Janet', role: 'owner', removedAt: null }],
      userId: 'janet',
      peopleName: 'Janet',
      settingsName: 'Janet',
      username: 'janetsmith26',
    })).toBe('Janet')
    expect(shownPersonName('janetsmith26', 'Janet', 'janetsmith26')).toBe('Janet')
    expect(shownPersonName('John', 'Janet', 'janetsmith26')).toBe('John')
    expect(replaceOwnerUsername('Fed by janetsmith26 at 6:09 PM', 'Janet', 'janetsmith26')).toBe('Fed by Janet at 6:09 PM')
    expect(
      reporterDisplayName({
        memberName: 'janetsmith26',
        role: 'owner',
        peopleName: 'Janet',
        username: 'janetsmith26',
      }),
    ).toBe('Janet')
    expect(reporterDisplayName({ memberName: 'Susan', role: 'helper', peopleName: 'Janet', username: 'janetsmith26' })).toBe('Susan')
    expect(reporterDisplayName({ memberName: 'janetsmith26', role: 'owner', username: 'janetsmith26' })).toBe('janetsmith26')
    const hidden = accountSignIn({
      name: 'Jimmie',
      email: 'jimmiefrench@users.didyoufeed.invalid',
      username: 'jimmiefrench',
    })
    expect(hidden).toEqual({ line: 'Signed in as Jimmie (username: jimmiefrench)', email: null })
    expect(hidden.line).not.toContain('didyoufeed.invalid')
    expect(accountSignIn({ name: 'Owner', email: 'jimmiefrench@users.didyoufeed.invalid', username: 'jimmiefrench' }).line).toBe(
      'Signed in as jimmiefrench',
    )
    expect(accountSignIn({ name: 'Caroline', email: 'caroline@barn.com', username: 'caroline' })).toEqual({
      line: 'Signed in',
      email: 'caroline@barn.com',
    })
    expect(visibleLoginLabel({ username: null, email: 'jimmiefrench@users.didyoufeed.invalid' })).toBe('')
    expect(visibleLoginLabel({ username: 'jimmiefrench', email: 'jimmiefrench@users.didyoufeed.invalid' })).toBe('jimmiefrench')
    expect(visibleLoginLabel({ username: null, email: 'caroline@barn.com' })).toBe('caroline@barn.com')
    const profile = readFileSync(new URL('../screens/Profile.tsx', import.meta.url), 'utf8')
    const access = readFileSync(new URL('../screens/Access.tsx', import.meta.url), 'utf8')
    const family = readFileSync(new URL('../screens/AddLogin.tsx', import.meta.url), 'utf8')
    const signup = readFileSync(new URL('../../supabase/functions/owner-signup/index.ts', import.meta.url), 'utf8')
    expect(profile).toContain('accountSignIn')
    expect(profile).not.toContain('{email}')
    expect(profile).not.toContain('didyoufeed.invalid')
    expect(access).not.toContain('didyoufeed.invalid')
    expect(access).toContain('visibleLoginLabel')
    expect(family).toContain('Create login')
    expect(signup).toContain('name: displayName')
    expect(readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')).toContain('name: displayName')
  })
})
