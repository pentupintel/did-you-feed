export const APP_VERSION = 'did-you-feed-129'

export const FEEDBACK_KINDS = [
  { id: 'issue', label: "Something's wrong", emoji: '🛠️' },
  { id: 'positive', label: 'I like this', emoji: '❤️' },
  { id: 'change', label: 'Request a change', emoji: '✏️' },
] as const

export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]['id']

const KIND_IDS = new Set<string>(FEEDBACK_KINDS.map((item) => item.id))

export function feedbackPage(hash: string): string {
  const clean = hash.trim()
  return clean || '#/today'
}

/** Null means the note can be sent. */
export function validateFeedback(input: { kind: string | null; message: string }): string | null {
  if (!input.kind || !KIND_IDS.has(input.kind)) return 'Choose what kind of note this is.'
  const message = input.message.trim()
  if (!message) return 'Write a short note.'
  if (message.length > 2000) return 'Keep it under 2,000 characters.'
  return null
}

export function isFeedbackKind(value: string | null): value is FeedbackKind {
  return Boolean(value && KIND_IDS.has(value))
}

/** The button belongs on Today, Horses, Calendar, and Profile. Not the welcome, sign-in, or setup screens. */
export function shouldShowFeedback(input: { signedIn: boolean; onboarded: boolean }): boolean {
  return input.signedIn && input.onboarded
}
