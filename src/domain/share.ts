import { INSTALL_APP_URL } from './install'

export function sitterUrl(origin: string, token: string): string {
  return `${origin.replace(/\/$/, '')}/#/sitter/${encodeURIComponent(token)}`
}

export function sitterShareText(name: string, link: string): string {
  const who = name.trim() || 'you'
  return `${who}, here's the sitter link for our barn on Did You Feed? ${link}`
}

/** iOS Messages wants `&body=` even when there is no phone number. */
export function smsHref(body: string): string {
  return `sms:&body=${encodeURIComponent(body)}`
}

/**
 * A text with no phone number. `sms:?&body=` opens Messages on iPhone and Messages or any SMS app on Android.
 * The body is percent-encoded, so line breaks, `&`, `#` and `+` in a password arrive as typed.
 */
export function smsLoginHref(body: string): string {
  return `sms:?&body=${encodeURIComponent(body)}`
}

/** The same words go in the text, the email, and the copy. */
export function loginShareMessage(input: { name: string; username: string; password: string }): string {
  const who = input.name.trim()
  return [
    `${who ? `${who}, here` : 'Here'} is your Did You Feed? login.`,
    '',
    'Open the link and sign in.',
    INSTALL_APP_URL,
    '',
    `Username: ${input.username}`,
    `Password: ${input.password}`,
  ].join('\n')
}

export const LOGIN_EMAIL_SUBJECT = 'Your Did You Feed? login'

export function mailtoHref(subject: string, body: string): string {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

export function sitterEmail(name: string, link: string): { subject: string; body: string } {
  return {
    subject: 'Sitter link for our barn on Did You Feed?',
    body: `${sitterShareText(name, link)}\n\nIt expires on its own. You don't need an account.`,
  }
}
