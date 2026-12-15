import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { APP_VERSION, FEEDBACK_KINDS, feedbackPage, shouldShowFeedback, validateFeedback } from './feedback'

describe('feedback form', () => {
  it('requires a kind and a note, and stops at 2,000 characters', () => {
    expect(validateFeedback({ kind: null, message: 'The photo vanished' })).toBe('Choose what kind of note this is.')
    expect(validateFeedback({ kind: 'other', message: 'The photo vanished' })).toBe('Choose what kind of note this is.')
    expect(validateFeedback({ kind: 'issue', message: '   ' })).toBe('Write a short note.')
    expect(validateFeedback({ kind: 'issue', message: '' })).toBe('Write a short note.')
    expect(validateFeedback({ kind: 'positive', message: 'a'.repeat(2001) })).toBe('Keep it under 2,000 characters.')
    expect(validateFeedback({ kind: 'issue', message: 'The photo vanished' })).toBeNull()
    expect(validateFeedback({ kind: 'positive', message: 'I like this' })).toBeNull()
    expect(validateFeedback({ kind: 'change', message: 'a'.repeat(2000) })).toBeNull()
    expect(FEEDBACK_KINDS.find((item) => item.id === 'positive')?.emoji).toBe('❤️')
  })

  it('stays hidden on signed-out screens and during setup', () => {
    expect(shouldShowFeedback({ signedIn: false, onboarded: false })).toBe(false)
    expect(shouldShowFeedback({ signedIn: false, onboarded: true })).toBe(false)
    expect(shouldShowFeedback({ signedIn: true, onboarded: false })).toBe(false)
    expect(shouldShowFeedback({ signedIn: true, onboarded: true })).toBe(true)
    const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8')
    const beforeApp = app.slice(0, app.indexOf('function Main'))
    expect(beforeApp).not.toContain('<FeedbackButton')
    expect(app.slice(app.indexOf('function Main'))).toContain('<FeedbackButton />')
    expect(readFileSync(new URL('../../src/screens/SignIn.tsx', import.meta.url), 'utf8')).not.toContain('Feedback')
    expect(readFileSync(new URL('../../src/screens/Onboarding.tsx', import.meta.url), 'utf8')).not.toContain('Feedback')
    expect(readFileSync(new URL('../../src/ui/Feedback.tsx', import.meta.url), 'utf8')).toContain('shouldShowFeedback')
  })

  it('records the open page and the cache version', () => {
    expect(feedbackPage('#/horses/charlie')).toBe('#/horses/charlie')
    expect(feedbackPage('  ')).toBe('#/today')
    const vite = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8')
    expect(vite).toContain(`cacheId: '${APP_VERSION}'`)
    const profile = readFileSync(new URL('../screens/Profile.tsx', import.meta.url), 'utf8')
    const body = profile.slice(profile.indexOf('return ('))
    expect(body.indexOf('<PushPanel />')).toBeLessThan(body.indexOf('block-label">Account'))
    expect(body.indexOf('<PushPanel />')).toBeLessThan(body.indexOf('RecoveryCodePanel'))
    expect(body).toContain('Barn setup')
    expect(readFileSync(new URL('../screens/BarnSetup.tsx', import.meta.url), 'utf8')).toContain('<AccessPanel')
  })
})
