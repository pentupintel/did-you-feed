import { APP_VERSION, feedbackPage, isFeedbackKind, validateFeedback, type FeedbackKind } from '../domain/feedback'
import { cleanFeedbackContact, feedbackContactProblem, isMissingContactColumn, messageWithContact } from '../domain/feedbackContact'
import { supabase } from './supabase'

export async function sendFeedback(input: {
  kind: string | null
  message: string
  contact: string
  barnId: string | null
  page?: string
  userAgent?: string
}): Promise<{ ok: true } | { ok: false; message: string }> {
  const problem = validateFeedback({ kind: input.kind, message: input.message })
  if (problem || !isFeedbackKind(input.kind)) return { ok: false, message: problem ?? 'Choose what kind of note this is.' }
  const contactProblem = feedbackContactProblem(input.contact)
  if (contactProblem) return { ok: false, message: contactProblem }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, message: "You're offline. Your note is still here. Try again when you're back." }
  }
  if (!supabase) return { ok: false, message: 'Sign in to send this.' }
  const session = await supabase.auth.getSession()
  if (!session.data.session) return { ok: false, message: 'Sign in to send this.' }
  const kind: FeedbackKind = input.kind
  const contact = cleanFeedbackContact(input.contact)
  const row = {
    kind,
    message: input.message.trim(),
    barn_id: input.barnId,
    page: feedbackPage(input.page ?? (typeof location === 'undefined' ? '' : location.hash)),
    app_version: APP_VERSION,
    user_agent: (input.userAgent ?? (typeof navigator === 'undefined' ? '' : navigator.userAgent)).slice(0, 500),
  }
  const { error } = await supabase.from('feedback').insert(contact ? { ...row, contact } : { ...row })
  if (!error) return { ok: true }
  if (contact && isMissingContactColumn(error)) {
    // The contact column is not there yet. Keep the contact at the end of the note instead.
    const retry = await supabase.from('feedback').insert({ ...row, message: messageWithContact(row.message, contact) })
    if (!retry.error) return { ok: true }
  }
  return { ok: false, message: "Couldn't send that just now. Your note is still here." }
}
