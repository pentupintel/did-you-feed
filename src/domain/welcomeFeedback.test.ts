import { describe, expect, it } from 'vitest'
import { dismissWelcome, markWelcomePending, shouldShowWelcome } from './welcomeNote'
import {
  cleanFeedbackContact,
  feedbackContactKind,
  feedbackContactProblem,
  isMissingContactColumn,
  messageWithContact,
  prefillFeedbackContact,
} from './feedbackContact'

function memory() {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  }
}

describe('welcome note', () => {
  it('shows only after setup is finished, and never again after it is closed', () => {
    const s = memory()
    expect(shouldShowWelcome('u1', s)).toBe(false)
    markWelcomePending('u1', s)
    expect(shouldShowWelcome('u1', s)).toBe(true)
    expect(shouldShowWelcome('u2', s)).toBe(false)
    dismissWelcome('u1', s)
    expect(shouldShowWelcome('u1', s)).toBe(false)
    markWelcomePending('u1', s)
    expect(shouldShowWelcome('u1', s)).toBe(false)
  })
})

describe('feedback contact', () => {
  it('accepts an email or a phone number, and may be left blank', () => {
    expect(feedbackContactKind('jane@example.com')).toBe('email')
    expect(feedbackContactKind('(443) 555-0142')).toBe('phone')
    expect(feedbackContactKind('+1 443 555 0142')).toBe('phone')
    expect(feedbackContactKind('555-0142')).toBe(null)
    expect(feedbackContactKind('hello')).toBe(null)
    expect(feedbackContactKind('sam@users.didyoufeed.com')).toBe(null)
    expect(feedbackContactProblem('')).toBe(null)
    expect(feedbackContactProblem('   ')).toBe(null)
    expect(feedbackContactProblem('not-a-contact')).toBe('That does not look like an email or phone number.')
    expect(feedbackContactProblem('jane@example.com')).toBe(null)
  })

  it('prefills a real email and never a made-up username address', () => {
    expect(prefillFeedbackContact({ recoveryEmail: 'real@example.com', sessionEmail: 'bob@users.didyoufeed.com' })).toBe('real@example.com')
    expect(prefillFeedbackContact({ recoveryEmail: null, sessionEmail: 'owner@example.com' })).toBe('owner@example.com')
    expect(prefillFeedbackContact({ recoveryEmail: null, sessionEmail: 'jo.abc@users.didyoufeed.com' })).toBe('')
    expect(prefillFeedbackContact({ recoveryEmail: null, sessionEmail: 'x@users.didyoufeed.invalid' })).toBe('')
    expect(cleanFeedbackContact('  Jane@Example.com ')).toBe('jane@example.com')
  })

  it('falls back into the message only when the contact column is missing', () => {
    expect(isMissingContactColumn({ code: 'PGRST204', message: "Could not find the 'contact' column of 'feedback' in the schema cache" })).toBe(true)
    expect(isMissingContactColumn({ code: '42501', message: 'new row violates row-level security policy' })).toBe(false)
    const text = messageWithContact('The list is confusing', 'jane@example.com')
    expect(text).toBe('The list is confusing\n\nContact: jane@example.com')
    expect(messageWithContact('x'.repeat(2000), 'jane@example.com').length).toBeLessThanOrEqual(2000)
  })
})
