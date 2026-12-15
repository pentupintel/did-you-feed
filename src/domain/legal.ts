/** Where the privacy policy, terms, and help live. These pages already exist on the marketing site (checked Dec 15, 2026). */
export const PRIVACY_URL = 'https://didyoufeed.com/privacy'
export const TERMS_URL = 'https://didyoufeed.com/terms'
export const SUPPORT_EMAIL = 'hello@didyoufeed.com'

/** The public, no-login deletion page. It is a route of the app, so no website change is needed. */
export const DELETE_ACCOUNT_PATH = '/delete-account'
export const DELETE_ACCOUNT_URL = `https://app.didyoufeed.com${DELETE_ACCOUNT_PATH}`

export function isDeleteAccountPath(pathname: string): boolean {
  return /^\/delete-account\/?$/.test(pathname)
}

/** One link every legal line uses, so the wording and the addresses cannot drift apart. */
export const LEGAL_LINKS: readonly { label: string; href: string }[] = [
  { label: 'Privacy Policy', href: PRIVACY_URL },
  { label: 'Terms of Service', href: TERMS_URL },
]

/** A prefilled email for someone who cannot sign in. It never asks for a password. */
export function deletionRequestMailto(): string {
  const subject = 'Delete my Did You Feed? account'
  const body = [
    'Please delete my Did You Feed? account.',
    '',
    'My username (do not send your password):',
    'My barn name:',
    'I am the barn owner / a helper (circle one):',
    'The email or phone I used for the barn, if any:',
  ].join('\n')
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}
