import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { keyboardIsOpen, shouldTreatAsReopen } from './resume'

describe('typing does not count as reopening the app', () => {
  it('treats a focused field or a short keyboard as open', () => {
    expect(keyboardIsOpen({ activeTag: 'INPUT', innerHeight: 800, viewportHeight: 800 })).toBe(true)
    expect(keyboardIsOpen({ activeTag: 'TEXTAREA', innerHeight: 800, viewportHeight: 400 })).toBe(true)
    expect(keyboardIsOpen({ activeTag: 'DIV', innerHeight: 800, viewportHeight: 500 })).toBe(true)
    expect(keyboardIsOpen({ activeTag: 'DIV', innerHeight: 800, viewportHeight: 780 })).toBe(false)
    expect(keyboardIsOpen({ activeTag: null, innerHeight: 800, viewportHeight: null })).toBe(false)
  })

  it('lands on Today only after a real background, not while the keyboard is up', () => {
    expect(shouldTreatAsReopen({ hiddenForMs: 50, hiddenDuringEdit: false, keyboardStillOpen: false })).toBe(false)
    expect(shouldTreatAsReopen({ hiddenForMs: 2000, hiddenDuringEdit: true, keyboardStillOpen: true })).toBe(false)
    expect(shouldTreatAsReopen({ hiddenForMs: 2000, hiddenDuringEdit: true, keyboardStillOpen: false })).toBe(false)
    expect(shouldTreatAsReopen({ hiddenForMs: 12_000, hiddenDuringEdit: true, keyboardStillOpen: false })).toBe(true)
    expect(shouldTreatAsReopen({ hiddenForMs: 2000, hiddenDuringEdit: false, keyboardStillOpen: false })).toBe(true)
    const sync = readFileSync(new URL('../data/sync.ts', import.meta.url), 'utf8')
    expect(sync).not.toContain("addEventListener('focus', resume)")
    expect(sync).toContain('shouldTreatAsReopen')
    const got = readFileSync(new URL('../ui/GotFeed.tsx', import.meta.url), 'utf8')
    expect(got).toContain("if (event.key === 'Enter') event.preventDefault()")
    expect(got).toContain('plainTextField')
    const checkoff = readFileSync(new URL('../ui/AnimalFeedings.tsx', import.meta.url), 'utf8')
    const done = checkoff.slice(checkoff.indexOf('export function CheckoffFeeds'))
    expect(done).toContain('todayFeedingGroups')
    expect(done).not.toContain('FeedPhoto')
    expect(done).not.toContain('item.photos')
    const sheet = readFileSync(new URL('./animalFeeding.ts', import.meta.url), 'utf8')
    const groups = sheet.slice(sheet.indexOf('export function todayFeedingGroups'), sheet.indexOf('export function feedingPlanSections'))
    expect(groups).toContain('feedItemLabel')
  })
})
