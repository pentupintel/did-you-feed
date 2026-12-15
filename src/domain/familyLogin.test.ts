import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { familyLoginError, familySaveResult, familyUsernameEmail, normalizeFamilyLogin } from './familyLogin'

describe('family logins', () => {
  it('builds a private address from the username and the barn', () => {
    expect(familyUsernameEmail('Keegan', '0383f1ca-1111-4111-8111-111111111111')).toBe(
      'keegan.0383f1ca@users.didyoufeed.com',
    )
    expect(normalizeFamilyLogin('Keegan')?.kind).toBe('username')
    expect(normalizeFamilyLogin('alex@barn.com')).toEqual({ kind: 'email', value: 'alex@barn.com' })
    expect(normalizeFamilyLogin('keegan.0383f1ca@users.didyoufeed.com')).toBeNull()
    expect(normalizeFamilyLogin('a')).toBeNull()
  })

  it('requires a name, a login, and 8 characters', () => {
    expect(familyLoginError({ name: '', login: 'keegan', password: 'longenough' })).toBe('Add their name.')
    expect(familyLoginError({ name: 'Keegan', login: '!!', password: 'longenough' })).toMatch(/username/)
    expect(familyLoginError({ name: 'Keegan', login: 'keegan', password: 'short' })).toBe('Use at least 8 characters.')
    expect(familyLoginError({ name: 'Keegan', login: 'keegan', password: 'longenough' })).toBeNull()
    expect(familyLoginError({ name: 'John', login: 'Johnsmith26', password: '123456789' })).toBeNull()
    expect(normalizeFamilyLogin('Johnsmith26')).toEqual({ kind: 'username', value: 'johnsmith26' })
  })

  it('treats a saved login as success and names a duplicate', () => {
    expect(familySaveResult({ data: { ok: true, login: { name: 'John' } }, status: null, errorMessage: null })).toEqual({ ok: true })
    expect(familySaveResult({ data: { ok: true }, status: 500, errorMessage: 'Could not save that login.' })).toEqual({ ok: true })
    expect(familySaveResult({ data: null, status: 409, errorMessage: null })).toEqual({
      ok: false,
      message: 'That username is taken, try another.',
    })
    expect(familySaveResult({ data: null, status: null, errorMessage: null })).toEqual({
      ok: false,
      message: 'Could not save that login.',
    })
  })

  it('creates the auth user only from the owner function and never deletes the row', () => {
    const fn = readFileSync(new URL('../../supabase/functions/family-login/index.ts', import.meta.url), 'utf8')
    const sql = readFileSync(new URL('../../supabase/migrations/20261203160000_family_logins.sql', import.meta.url), 'utf8')
    const config = readFileSync(new URL('../../supabase/config.toml', import.meta.url), 'utf8')
    expect(fn).toContain('requireOwner')
    expect(fn).toContain('email_confirm: true')
    expect(fn).toContain('usernameTaken')
    expect(fn).toContain('deleteUser')
    expect(fn).toContain('familyLoginEmail')
    expect(sql).toContain('resolve_family_username')
    expect(sql).toContain('grant execute on function public.resolve_family_username(text) to anon, authenticated')
    expect(sql.toLowerCase()).not.toContain('delete from')
    expect(config).toContain('[functions.family-login]')
    expect(config).toContain('verify_jwt = true')
  })
})
