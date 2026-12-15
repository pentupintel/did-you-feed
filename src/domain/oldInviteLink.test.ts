import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hashOnAppOpen } from './gate'
import { OLD_INVITE_LINE, clearOldInviteLink, isOldInviteUrl, markOldInviteLink, oldInviteTarget, readOldInviteLink } from './oldInviteLink'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('old invite links', () => {
  it('spots #/join/CODE, /join/CODE, and ?join=CODE', () => {
    expect(isOldInviteUrl({ pathname: '/', search: '', hash: '#/join/3b802a0da6' })).toBe(true)
    expect(isOldInviteUrl({ pathname: '/join/3b802a0da6', search: '', hash: '' })).toBe(true)
    expect(isOldInviteUrl({ pathname: '/join/3b802a0da6', search: '', hash: '#/join/3b802a0da6' })).toBe(true)
    expect(isOldInviteUrl({ pathname: '/', search: '?join=3b802a0da6', hash: '' })).toBe(true)
    expect(isOldInviteUrl({ pathname: '/join', search: '', hash: '' })).toBe(true)
  })

  it('leaves every other link alone', () => {
    expect(isOldInviteUrl({ pathname: '/', search: '', hash: '' })).toBe(false)
    expect(isOldInviteUrl({ pathname: '/', search: '', hash: '#/today' })).toBe(false)
    expect(isOldInviteUrl({ pathname: '/', search: '', hash: '#/sitter/abc' })).toBe(false)
    expect(isOldInviteUrl({ pathname: '/', search: '?reminder=1', hash: '#/calendar/2026-12-12' })).toBe(false)
    expect(isOldInviteUrl({ pathname: '/joined', search: '', hash: '' })).toBe(false)
    expect(isOldInviteUrl({ pathname: '/reset-password', search: '', hash: '' })).toBe(false)
  })

  it('sends a signed-out visitor to sign-in and a signed-in person to Today', () => {
    expect(oldInviteTarget(false)).toBe('#/signin')
    expect(oldInviteTarget(true)).toBe('#/today')
    expect(hashOnAppOpen('#/join/3b802a0da6', true)).toBe('#/today')
  })

  it('says one short line', () => {
    expect(OLD_INVITE_LINE).toBe("Invite links aren't used anymore. Ask your barn owner for your username and password.")
  })

  it('remembers the old link until it is cleared', () => {
    const store = new Map<string, string>()
    const fake = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    }
    ;(globalThis as { sessionStorage?: unknown }).sessionStorage = fake
    try {
      expect(readOldInviteLink()).toBe(false)
      markOldInviteLink()
      expect(readOldInviteLink()).toBe(true)
      clearOldInviteLink()
      expect(readOldInviteLink()).toBe(false)
    } finally {
      delete (globalThis as { sessionStorage?: unknown }).sessionStorage
    }
  })

  it('wires the redirect and shows the line on the normal sign-in form', () => {
    const app = read('../App.tsx')
    expect(app).toContain('isOldInviteUrl(url)')
    expect(app).toContain("oldInviteTarget(false)")
    expect(app).toContain("location.hash = oldInviteTarget(true)")
    expect(app).not.toContain("name: 'join'")
    expect(app).not.toContain('InviteWelcome')
    expect(app).not.toContain('DeadInvite')
    const signIn = read('../screens/SignIn.tsx')
    expect(signIn).toContain('OLD_INVITE_LINE')
    expect(signIn).toContain("readOldInviteLink() ? 'in' : 'pick'")
    expect(signIn).not.toContain('InviteWelcome')
    expect(signIn).not.toContain('DeadInvite')
    expect(signIn).not.toContain('export function Join(')
  })

  it('keeps a visible Back button on the sign-in form the old link opens', () => {
    const signIn = read('../screens/SignIn.tsx')
    const form = signIn.slice(signIn.indexOf('const form'))
    expect(form).toContain('<BackButton')
    expect(form).toContain('label="Back"')
  })

  it('leaves no invite screens, invite text, or invite calls in the app', () => {
    for (const gone of ['deadInvite.ts', 'joinAttempt.ts', 'inviteReconcile.ts', 'acceptResult.ts', 'invite.ts']) {
      expect(() => read('./' + gone)).toThrow()
    }
    const css = read('../index.css')
    expect(css).not.toContain('.welcome-invite')
  })
})
