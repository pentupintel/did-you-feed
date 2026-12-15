import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { LOGIN_EMAIL_SUBJECT, loginShareMessage, smsLoginHref, mailtoHref, sitterUrl } from './share'

describe('share links', () => {
  it('builds the sitter link from the site origin', () => {
    expect(sitterUrl('https://did-you-feed-one.vercel.app/', 'abc')).toBe(
      'https://did-you-feed-one.vercel.app/#/sitter/abc',
    )
  })

  it('has no invite link, invite text, or invite email left', async () => {
    const share = await import('./share')
    for (const gone of ['joinLink', 'inviteShareText', 'inviteEmail', 'activeInvites', 'INVITE_OPEN_UNTIL']) {
      expect(gone in share).toBe(false)
    }
    const ui = readFileSync(new URL('../ui/share.tsx', import.meta.url), 'utf8')
    expect(ui).not.toContain('InviteShare')
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    for (const rpc of ['create_invite', 'revoke_invite', 'lookup_invite', 'accept_invite']) {
      expect(remote).not.toContain(rpc)
    }
    expect(remote).not.toContain("from('invites')")
  })

  it('shares one login message by text, email, and copy', () => {
    const text = loginShareMessage({ name: 'Rae', username: 'rae.b', password: 'p&ss #1+x' })
    expect(text).toBe(
      'Rae, here is your Did You Feed? login.\n\nOpen the link and sign in.\nhttps://app.didyoufeed.com\n\nUsername: rae.b\nPassword: p&ss #1+x',
    )
    const sms = smsLoginHref(text)
    expect(sms.startsWith('sms:?&body=')).toBe(true)
    expect(sms).not.toMatch(/[ \n#+](?=.*$)/)
    expect(decodeURIComponent(sms.slice('sms:?&body='.length))).toBe(text)
    expect(sms).toContain('%26')
    expect(sms).toContain('%0A')
    const mail = mailtoHref(LOGIN_EMAIL_SUBJECT, text)
    expect(mail.startsWith('mailto:?subject=Your%20Did%20You%20Feed%3F%20login&body=')).toBe(true)
    expect(decodeURIComponent(mail.split('&body=')[1])).toBe(text)
  })

  it('shows the password only on the confirmation sheet', () => {
    const ui = readFileSync(new URL('../screens/AddLogin.tsx', import.meta.url), 'utf8')
    expect(ui).toContain('Text it')
    expect(ui).toContain('Email it')
    expect(ui).toContain('Copy')
    expect(ui).toContain('Login created')
    expect(ui).toContain('How to add a helper')
    expect(ui.indexOf('How to add a helper')).toBeLessThan(ui.indexOf('Create login'))
  })
})
