import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { barnPeople, passwordResetRoute } from './accessPeople'

describe('one person list', () => {
  it('shows each person once and keeps a made login on that row', () => {
    const people = barnPeople({
      members: [
        { id: 'owner', name: 'Caroline', role: 'owner', removed_at: null, ends_at: null, co_owner: false },
        { id: 'keegan', name: 'Keegan', role: 'helper', removed_at: null, ends_at: null, co_owner: false },
        { id: 'pat', name: 'Pat', role: 'helper', removed_at: null, ends_at: null, co_owner: true },
        { id: 'sue', name: 'Sue', role: 'sitter', removed_at: null, ends_at: '2026-12-20T23:59:00.000Z', co_owner: false },
        { id: 'gone', name: 'Gone', role: 'helper', removed_at: '2026-12-01T00:00:00.000Z', ends_at: null, co_owner: false },
      ],
      logins: [{ id: 'login-keegan', name: 'Keegan', username: 'keegan', email: null }],
      sitters: [{ id: 'login-sue', name: 'Sue', username: 'sue', email: null, endsOn: '2026-12-20' }],
    })
    expect(people.map((person) => `${person.name}:${person.role}`)).toEqual([
      'Caroline:Owner',
      'Pat:Co-owner',
      'Keegan:Helper',
      'Sue:Sitter',
    ])
    expect(people.find((person) => person.name === 'Keegan')).toMatchObject({
      loginId: 'login-keegan',
      username: 'keegan',
      joinedByInvite: false,
    })
    expect(people.find((person) => person.name === 'Pat')?.joinedByInvite).toBe(true)
    expect(people.find((person) => person.name === 'Sue')?.endsOn).toBe('2026-12-20')
    expect(people.find((person) => person.name === 'Caroline')?.joinedByInvite).toBe(false)
  })

  it('matches a made login by auth user id when the names differ', () => {
    const people = barnPeople({
      members: [
        { id: 'member', name: 'Jordan Blake', role: 'helper', removed_at: null, ends_at: null, co_owner: false, userId: 'user-1' },
      ],
      logins: [{ id: 'login', name: 'J Blake', username: 'jordan', email: null, userId: 'user-1' }],
      sitters: [],
    })
    expect(people).toHaveLength(1)
    expect(people[0]).toMatchObject({ memberId: 'member', loginId: 'login', username: 'jordan', joinedByInvite: false })
    expect(passwordResetRoute(people[0]!)).toBe('member')
  })

  it('does not pair a login with a member who has a different auth user', () => {
    const people = barnPeople({
      members: [
        { id: 'member', name: 'Jordan', role: 'helper', removed_at: null, ends_at: null, co_owner: false, userId: 'user-1' },
      ],
      logins: [{ id: 'login', name: 'Jordan', username: 'jordan', email: null, userId: 'user-2' }],
      sitters: [],
    })
    expect(people.find((person) => person.memberId === 'member')?.loginId).toBeNull()
    const made = people.find((person) => person.loginId === 'login')
    expect(made?.memberId).toBeNull()
    expect(passwordResetRoute(made!)).toBe('login')
    expect(passwordResetRoute({ memberId: null, loginId: null })).toBe('none')
  })

  it('keeps a login that has not shown up as a member yet', () => {
    const people = barnPeople({
      members: [],
      logins: [{ id: 'login', name: 'Alex', username: 'alex', email: null }],
      sitters: [],
    })
    expect(people).toEqual([
      expect.objectContaining({ name: 'Alex', role: 'Helper', memberId: null, loginId: 'login' }),
    ])
  })

  it('picks one person and lets the owner type a new password', () => {
    const access = readFileSync(new URL('../screens/Access.tsx', import.meta.url), 'utf8')
    const logins = readFileSync(new URL('../screens/AddLogin.tsx', import.meta.url), 'utf8')
    const setup = readFileSync(new URL('../screens/BarnSetup.tsx', import.meta.url), 'utf8')
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    const fn = readFileSync(new URL('../../supabase/functions/reset-member-password/index.ts', import.meta.url), 'utf8')
    expect(access).toContain('In this barn')
    expect(access).toContain('Choose a person')
    expect(access).toContain('<select')
    expect(access).toContain('setPicked(\'\')')
    expect(access).not.toContain('aria-expanded')
    expect(access).not.toContain('access-person-toggle')
    expect(access).toContain('setMemberAccess(')
    expect(access).toContain('Reset password')
    expect(access).toContain('Confirm new password')
    expect(access).toContain('Password changed. Share it with them privately.')
    expect(access).toContain('>New password<')
    expect(access).toContain('>Confirm new password<')
    expect(access).toContain('At least 8 characters.')
    expect(access).toContain("action: 'reset'")
    expect(access).not.toContain('sendResetEmail')
    expect(access).not.toContain('resetPassword(')
    expect(access).toContain("location.hash = '#/profile'")
    expect(access).not.toContain('Joined by invite')
    expect(access).toContain('<AddLogin')
    expect(access).not.toContain('Send an invite')
    expect(access).not.toContain('InviteShare')
    expect(access).not.toContain('createInvite')
    expect(access).not.toContain('Or make a login for them')
    expect(access).not.toContain('family member')
    expect(access).not.toContain('Family members')
    expect(logins).not.toContain('rows.map')
    expect(logins).toContain('How to add a helper')
    expect(logins).toContain('Create login')
    expect(logins.slice(logins.indexOf('return ('))).not.toContain('family')
    expect(access).not.toContain('One barn account')
    expect(access).not.toContain('Helpers and sitter links are unlimited')
    expect(access).not.toContain('no fee per person')
    expect(access).toContain('<h2 className="section-label">Access</h2>')
    expect(access).toContain('Remove someone and they lose access right away.')
    expect(access).toContain('In this barn')
    expect(setup).toContain("section === 'people' ? 'People & Access' : 'Barn setup'")
    expect(setup).toContain('<BackButton label="Barn setup"')
    expect(setup).not.toContain('section-label">People & access')
    const picker = css.slice(css.indexOf('.person-picker'))
    expect(picker.slice(0, 500)).toContain('#fffdf6')
    expect(picker.slice(0, 500)).toContain('#2b2420')
    expect(picker.slice(0, 500)).toContain('#990a14')
    expect(picker.slice(0, 500)).toContain('min-height: 52px')
    expect(fn).toContain('requireOwner')
    expect(fn).toContain('updateUserById')
    expect(fn).toContain('This person uses their login in another barn too. Ask them to change it from their Profile.')
    expect(fn).toContain('familyPasswordOk')
    expect(fn).not.toContain('/auth/v1/recover')
    expect(fn).not.toContain('resetPasswordForEmail')
    expect(fn).not.toContain('create table')
    expect(setup).toContain('>People & Access<')
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    expect(remote).toContain("rpc('set_member_access'")
    expect(remote).toContain("functions.invoke('reset-member-password'")
  })
})
