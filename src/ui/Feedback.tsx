import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { sendFeedback } from '../data/feedback'
import { FEEDBACK_KINDS, shouldShowFeedback, type FeedbackKind } from '../domain/feedback'
import { useBarn } from '../state/BarnContext'
import { useAuthSession } from '../state/useAuthSession'
import { readRecoveryEmail } from '../data/remote'
import { feedbackContactMemoryKey, feedbackContactProblem, prefillFeedbackContact } from '../domain/feedbackContact'
import { Sheet } from './chrome'

export function FeedbackButton() {
  const { snap } = useBarn()
  const session = useAuthSession()
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<FeedbackKind | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [thanks, setThanks] = useState(false)
  const [contact, setContact] = useState('')
  const [contactTouched, setContactTouched] = useState(false)

  useEffect(() => {
    if (!open || session.status !== 'in' || contactTouched) return
    let live = true
    const userId = session.userId
    let remembered = ''
    try {
      remembered = userId ? localStorage.getItem(feedbackContactMemoryKey(userId)) ?? '' : ''
    } catch {
      remembered = ''
    }
    if (remembered) {
      setContact((current) => current || remembered)
      return
    }
    void readRecoveryEmail().then((recoveryEmail) => {
      if (!live) return
      const prefill = prefillFeedbackContact({ recoveryEmail, sessionEmail: session.email })
      if (prefill) setContact((current) => current || prefill)
    })
    return () => {
      live = false
    }
  }, [open, session.status, session.userId, session.email, contactTouched])

  function close() {
    setOpen(false)
    setError('')
    setBusy(false)
    if (thanks) {
      setThanks(false)
      setKind(null)
      setMessage('')
    }
  }

  async function submit() {
    if (busy) return
    setBusy(true)
    setError('')
    const contactProblem = feedbackContactProblem(contact)
    if (contactProblem) {
      setBusy(false)
      setError(contactProblem)
      return
    }
    const result = await sendFeedback({
      kind,
      message,
      contact,
      barnId: snap?.settings.barnId ?? null,
    })
    setBusy(false)
    if (!result.ok) {
      setError(result.message)
      return
    }
    try {
      if (session.userId) localStorage.setItem(feedbackContactMemoryKey(session.userId), contact.trim())
    } catch {
      /* ignore */
    }
    setThanks(true)
  }

  const inApp = Boolean(snap?.settings.onboarded || snap?.settings.barnId)
  if (!shouldShowFeedback({ signedIn: session.status === 'in', onboarded: inApp })) return null

  return (
    <>
      <button
        type="button"
        className="feedback-launch"
        onClick={() => setOpen(true)}
      >
        Feedback
      </button>
      {open
        ? createPortal(
            <Sheet title="Send feedback" onClose={close}>
              {thanks ? (
                <>
                  <p className="lede">Thank you. We'll get back to you within 24 hours.</p>
                  <button type="button" className="feedback-send" onClick={close}>Done</button>
                </>
              ) : (
                <>
                  <p className="feedback-sub">Tell us what's working, what's not, or what you'd change.</p>
                  {session.status === 'in' ? null : <p className="hint">Sign in to send this.</p>}
                  <div className="feedback-kinds">
                    {FEEDBACK_KINDS.map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        className={kind === item.id ? 'feedback-card on' : 'feedback-card'}
                        aria-pressed={kind === item.id}
                        onClick={() => setKind(item.id)}
                      >
                        <span className="feedback-emoji" aria-hidden="true">
                          {item.emoji}
                        </span>
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <label className="field-wrap">
                    <span className="sr-only">Message</span>
                    <textarea
                      className="field"
                      rows={5}
                      maxLength={2000}
                      placeholder="Your message"
                      value={message}
                      onChange={(event) => {
                        setMessage(event.target.value)
                        setError('')
                      }}
                    />
                  </label>
                  <p className="feedback-count">{message.length} / 2000</p>
                  <label className="field-wrap">
                    <span>Email or phone number (optional)</span>
                    <input
                      className="field"
                      type="text"
                      inputMode="email"
                      autoComplete="email"
                      placeholder="So we can get back to you"
                      value={contact}
                      onChange={(event) => {
                        setContactTouched(true)
                        setContact(event.target.value)
                        setError('')
                      }}
                    />
                  </label>
                  <p className="hint">Add one if you'd like us to reply. We get back to people within 24 hours.</p>
                  {error ? <p className="hint warn">{error}</p> : null}
                  <button type="button" className="feedback-send" disabled={busy || session.status !== 'in'} onClick={() => void submit()}>
                    {busy ? 'Sending…' : 'Send feedback'}
                  </button>
                  <button type="button" className="feedback-cancel" onClick={close}>
                    Cancel
                  </button>
                </>
              )}
            </Sheet>,
            document.body,
          )
        : null}
    </>
  )
}
