import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { chooseBarnLink, memberBarnTitle, shouldLinkBarn } from './linkBarn'

const owner = { barn_id: 'barn-1', role: 'owner', name: 'Caroline', removed_at: null }

describe('chooseBarnLink', () => {
  it('uses the live membership and does not create another barn', () => {
    expect(chooseBarnLink({ members: [owner], ownedBarnId: 'barn-1', localBarnId: null })).toEqual({
      kind: 'attach',
      barnId: 'barn-1',
      role: 'owner',
      name: 'Caroline',
    })
  })

  it('adds the owner membership when the barn row exists and the member row does not', () => {
    expect(chooseBarnLink({ members: [], ownedBarnId: 'barn-1', localBarnId: null })).toEqual({
      kind: 'add-owner',
      barnId: 'barn-1',
    })
  })

  it('creates a barn only when this login has none', () => {
    expect(chooseBarnLink({ members: [], ownedBarnId: null, localBarnId: null })).toEqual({ kind: 'create' })
  })

  it('does not treat a removed member as a reason to open a second barn', () => {
    expect(
      chooseBarnLink({
        members: [{ ...owner, removed_at: '2026-12-02T00:00:00Z' }],
        ownedBarnId: 'barn-1',
        localBarnId: 'barn-1',
      }),
    ).toEqual({ kind: 'add-owner', barnId: 'barn-1' })
  })

  it('stops when the phone was in a barn this login no longer belongs to', () => {
    expect(chooseBarnLink({ members: [], ownedBarnId: null, localBarnId: 'other-barn' })).toEqual({ kind: 'removed' })
  })
})

describe('memberBarnTitle', () => {
  it('uses the barn name a member can read, including a co-owner', () => {
    expect(memberBarnTitle({ remoteName: 'Manor Woods', lookupFailed: false, localName: '' })).toBe('Manor Woods')
    expect(memberBarnTitle({ remoteName: 'Manor Woods', lookupFailed: false, localName: 'My barn' })).toBe('Manor Woods')
  })

  it('uses the placeholder only when that read fails and the phone has no name', () => {
    expect(memberBarnTitle({ remoteName: null, lookupFailed: true, localName: '' })).toBe('My barn')
    expect(memberBarnTitle({ remoteName: 'Manor Woods', lookupFailed: true, localName: '' })).toBe('My barn')
  })

  it('does not wipe an owner’s saved name with a blank read', () => {
    expect(memberBarnTitle({ remoteName: '  ', lookupFailed: false, localName: 'Manor Woods' })).toBe('Manor Woods')
    expect(memberBarnTitle({ remoteName: null, lookupFailed: true, localName: 'Manor Woods' })).toBe('Manor Woods')
  })

  it('looks up barns.name for the membership barn, not only a barn this login owns', () => {
    const source = readFileSync(new URL('./remote.ts', import.meta.url), 'utf8')
    const start = source.indexOf('async function connectBarnOnce')
    const end = source.indexOf('export async function saveAskWaterChecked')
    const fn = source.slice(start, end)
    expect(fn).toContain(".from('barns').select('name').eq('id', choice.barnId)")
    expect(fn).toContain('memberBarnTitle')
  })
})

describe('shouldLinkBarn', () => {
  it('links on sign-in and on the session restored at launch, not on a token refresh', () => {
    expect(shouldLinkBarn('SIGNED_IN')).toBe(true)
    expect(shouldLinkBarn('INITIAL_SESSION')).toBe(true)
    expect(shouldLinkBarn('TOKEN_REFRESHED')).toBe(false)
    expect(shouldLinkBarn('SIGNED_OUT')).toBe(false)
  })
})
