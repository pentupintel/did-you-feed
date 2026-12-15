import { describe, expect, it } from 'vitest'
import { passwordSkipRemembered, rememberPasswordSkip, shouldOfferFamilyPassword } from './familyPassword'

function memory() {
  const bag = new Map<string, string>()
  return {
    getItem: (key: string) => bag.get(key) ?? null,
    setItem: (key: string, value: string) => {
      bag.set(key, value)
    },
  }
}

describe('skip the family password prompt', () => {
  it('lets them in even when the server still wants a new password', () => {
    expect(shouldOfferFamilyPassword({ serverSaysPrompt: true, skipped: true })).toBe(false)
    expect(shouldOfferFamilyPassword({ serverSaysPrompt: true, skipped: false })).toBe(true)
    expect(shouldOfferFamilyPassword({ serverSaysPrompt: false, skipped: false })).toBe(false)
  })

  it('remembers the skip for that person on the next launch', () => {
    const store = memory()
    expect(passwordSkipRemembered(store, 'user-1')).toBe(false)
    rememberPasswordSkip(store, 'user-1')
    expect(passwordSkipRemembered(store, 'user-1')).toBe(true)
    expect(passwordSkipRemembered(store, 'user-2')).toBe(false)
  })
})
