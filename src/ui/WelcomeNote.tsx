import { useState } from 'react'
import { createPortal } from 'react-dom'
import { dismissWelcome, shouldShowWelcome, WELCOME_EMAIL, WELCOME_TITLE } from '../domain/welcomeNote'
import { useAuthSession } from '../state/useAuthSession'
import { BackButton } from './chrome'

/** Shown once, after a new owner finishes sign-up and barn setup. Closing it lands on Today. */
export function WelcomeNotePopup() {
  const session = useAuthSession()
  const [closed, setClosed] = useState(false)
  if (closed || session.status !== 'in' || !shouldShowWelcome(session.userId)) return null

  function close() {
    dismissWelcome(session.userId)
    setClosed(true)
    location.hash = '#/today'
  }

  return createPortal(
    <div className="backdrop welcome-note-backdrop" role="presentation" onClick={close}>
      <div
        className="sheet welcome-note"
        role="dialog"
        aria-modal="true"
        aria-label={WELCOME_TITLE}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sheet-top">
          <BackButton label="Back" onClick={close} />
        </div>
        <div className="welcome-note-body">
          <h2>{WELCOME_TITLE}</h2>
          <p>
            Questions or ideas? Email <a href={'mailto:' + WELCOME_EMAIL}>{WELCOME_EMAIL}</a> or tap the Feedback button
            anytime. We'll get back to you within 24 hours.
          </p>
          <button type="button" className="btn-red" onClick={close}>
            Got it
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
