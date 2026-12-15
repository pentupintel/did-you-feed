import { describe, expect, it } from 'vitest'
import { entryScreen, hashOnAppOpen, holdForBarnLink, holdTodayLists } from './gate'

describe('entryScreen', () => {
  it('asks a new visitor to sign in before barn setup', () => {
    expect(entryScreen({ route: 'app', signedIn: false, onboarded: false, barnId: null })).toBe('welcome')
  })

  it('sends a signed-in owner with no barn into setup', () => {
    expect(entryScreen({ route: 'app', signedIn: true, onboarded: false, barnId: null })).toBe('setup')
    expect(entryScreen({ route: 'app', signedIn: true, onboarded: false, barnId: null, recoveryHold: true })).toBe('welcome')
  })

  it('opens Today when the account already has a barn', () => {
    expect(entryScreen({ route: 'app', signedIn: true, onboarded: false, barnId: 'barn-1' })).toBe('app')
  })

  it('keeps a barn that was set up on this phone before login', () => {
    expect(entryScreen({ route: 'app', signedIn: true, onboarded: true, barnId: null })).toBe('app')
  })

  it('has no invite or join screen, and a helper who already has a barn only sees the install step', () => {
    expect(entryScreen({ route: 'app', signedIn: false, onboarded: false, barnId: null })).toBe('welcome')
    expect(entryScreen({ route: 'app', signedIn: true, onboarded: false, barnId: 'barn-1', showInstall: true, role: 'helper' })).toBe('install')
  })

  it('never puts a helper into barn setup, even when the barn id has not been saved yet', () => {
    expect(entryScreen({
      route: 'app',
      signedIn: true,
      onboarded: false,
      barnId: null,
      role: 'helper',
      memberBarnId: 'barn-1',
      showInstall: true,
    })).toBe('install')
    expect(entryScreen({
      route: 'app',
      signedIn: true,
      onboarded: false,
      barnId: null,
      memberBarnId: 'barn-1',
      showInstall: false,
    })).toBe('app')
    expect(entryScreen({
      route: 'app',
      signedIn: true,
      onboarded: false,
      barnId: null,
      role: null,
      showInstall: true,
    })).toBe('setup')
  })

  it('leaves sitter links open with no account', () => {
    expect(entryScreen({ route: 'sitter', signedIn: false, onboarded: false, barnId: null })).toBe('sitter')
  })
})

describe('opening the app lands on Today', () => {
  it('sends an existing member to Today from Profile, sign-in, and a magic link', () => {
    expect(hashOnAppOpen('#/profile', true)).toBe('#/today')
    expect(hashOnAppOpen('#/signin', true)).toBe('#/today')
    expect(hashOnAppOpen('#access_token=abc&type=magiclink', true)).toBe('#/today')
    expect(hashOnAppOpen('#/horses', true)).toBe('#/today')
    expect(hashOnAppOpen('', true)).toBe('#/today')
    expect(hashOnAppOpen('#/join/3b802a0da6', true)).toBe('#/today')
    expect(hashOnAppOpen('#/sitter/abc', true)).toBe('#/sitter/abc')
  })

  it('does not send a brand-new setup to Today', () => {
    expect(hashOnAppOpen('#/profile', false)).toBe('#/profile')
  })
})

describe('first-run setup waits until the account link finishes', () => {
  it('holds an empty signed-in phone and lets a known barn through', () => {
    expect(holdForBarnLink({ signedIn: true, onboarded: false, barnId: null, linkPending: true })).toBe(true)
    expect(holdForBarnLink({ signedIn: true, onboarded: false, barnId: 'barn-1', linkPending: true })).toBe(false)
    expect(holdForBarnLink({ signedIn: true, onboarded: true, barnId: null, linkPending: true })).toBe(false)
    expect(holdForBarnLink({ signedIn: true, onboarded: false, barnId: null, linkPending: false })).toBe(false)
    expect(holdForBarnLink({ signedIn: false, onboarded: false, barnId: null, linkPending: true })).toBe(false)
  })

  it('holds an empty Today until the first sync, and keeps chores that are already here', () => {
    expect(holdTodayLists({ linkPending: true, taskCount: 0 })).toBe(true)
    expect(holdTodayLists({ linkPending: true, taskCount: 3 })).toBe(false)
    expect(holdTodayLists({ linkPending: false, taskCount: 0 })).toBe(false)
  })
})
