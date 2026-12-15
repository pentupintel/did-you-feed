import { isDeliverableEmail, isInternalAccountEmail } from './ownerAccount'

/** How we reach the person who sent feedback: an email address or a phone number. */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function feedbackContactKind(value: string): 'email' | 'phone' | null {
  const clean = value.trim()
  if (!clean) return null
  if (clean.includes('@')) return EMAIL.test(clean) && isDeliverableEmail(clean) ? 'email' : null
  if (!/^[+\d\s().-]+$/.test(clean)) return null
  const digits = clean.replace(/\D/g, '')
  if (digits.length < 10 || digits.length > 15) return null
  return 'phone'
}

/** The contact is optional. Null means it can be used, including when it is left blank. */
export function feedbackContactProblem(value: string): string | null {
  if (!value.trim()) return null
  if (!feedbackContactKind(value)) return 'That does not look like an email or phone number.'
  return null
}

/** The value saved with the note. Blank stays blank. */
export function cleanFeedbackContact(value: string): string {
  const clean = value.trim().replace(/\s+/g, ' ')
  return feedbackContactKind(clean) === 'email' ? clean.toLowerCase() : clean
}

/** Prefill: the recovery email first, then the sign-in email. Never a made-up username address. */
export function prefillFeedbackContact(input: { recoveryEmail?: string | null; sessionEmail?: string | null }): string {
  for (const candidate of [input.recoveryEmail, input.sessionEmail]) {
    const clean = (candidate ?? '').trim()
    if (clean && !isInternalAccountEmail(clean) && feedbackContactKind(clean) === 'email') return clean.toLowerCase()
  }
  return ''
}

/** Remember the last contact this person typed, so the next note starts filled in. */
export function feedbackContactMemoryKey(userId: string): string {
  return 'dyf-feedback-contact:' + userId
}

/** True when the insert failed only because the contact column is not there yet. */
export function isMissingContactColumn(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false
  const text = (error.message ?? '').toLowerCase()
  if (!text.includes('contact')) return false
  return error.code === 'PGRST204' || error.code === '42703' || text.includes('column')
}

/** Before the contact column exists, keep the contact with the note itself. */
export function messageWithContact(message: string, contact: string): string {
  const base = message.trim()
  const suffix = '\n\nContact: ' + contact
  return base.slice(0, Math.max(0, 2000 - suffix.length)) + suffix
}
