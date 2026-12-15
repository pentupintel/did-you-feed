import { LEGAL_LINKS, PRIVACY_URL, SUPPORT_EMAIL, TERMS_URL } from '../domain/legal'

/** Privacy Policy and Terms of Service. Opens the pages on didyoufeed.com in the browser. */
export function LegalLinks({ tone = 'dark', help = false }: { tone?: 'dark' | 'light'; help?: boolean }) {
  return (
    <nav className={`legal-links ${tone}`} aria-label="Legal">
      {LEGAL_LINKS.map((link) => (
        <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer">
          {link.label}
        </a>
      ))}
      {help ? <a href={`mailto:${SUPPORT_EMAIL}`}>Contact us</a> : null}
    </nav>
  )
}

/** Shown on the create-account form. */
export function AgreeLine() {
  return (
    <p className="hint legal-agree">
      By creating an account, you agree to the{' '}
      <a href={TERMS_URL} target="_blank" rel="noopener noreferrer">Terms of Service</a> and{' '}
      <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">Privacy Policy</a>.
    </p>
  )
}
