import { useEffect, useState } from 'react'
import { loadBarnBilling } from '../data/billing'
import { deleteMyAccount } from '../data/accountDeletion'
import {
  DELETE_WORD,
  deleteWordOk,
  deletionCopy,
  deletionKind,
  subscriptionNote,
  type DeletionCopy,
  type DeletionKind,
  type SubscriptionNote,
} from '../domain/accountDeletion'
import { SUPPORT_EMAIL, deletionRequestMailto } from '../domain/legal'
import { useBarn } from '../state/BarnContext'
import { BackButton, Sheet, Wordmark } from '../ui/chrome'
import { LegalLinks } from '../ui/LegalLinks'

function Bullets({ title, items }: { title: string; items: string[] }) {
  return (
    <>
      <h3 className="del-head">{title}</h3>
      <ul className="del-list">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </>
  )
}

/**
 * In-app "Delete my account" (Apple 5.1.1(v)). Two steps, and a Back button on both:
 * 1. What happens. 2. Type DELETE. The top Back goes one step back, then closes. Nothing happens until step 2 is confirmed.
 */
export function DeleteAccountSheet({ onClose, onDeleted }: { onClose: () => void; onDeleted: () => void }) {
  const { snap } = useBarn()
  const kind: DeletionKind = deletionKind({ role: snap?.settings.role, coOwner: snap?.settings.coOwner })
  const barnId = snap?.settings.barnId ?? null
  const helperCount = (snap?.members ?? []).filter((row) => !row.removedAt && row.role !== 'owner' && row.userId !== snap?.settings.userId).length
  const [step, setStep] = useState<'what' | 'confirm'>('what')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [unavailable, setUnavailable] = useState(false)
  const [note, setNote] = useState<SubscriptionNote>(kind === 'primary-owner' ? 'unknown' : 'none')
  const [periodEnd, setPeriodEnd] = useState<string | null>(null)

  useEffect(() => {
    if (kind !== 'primary-owner' || !barnId) return
    let stop = false
    void loadBarnBilling(barnId).then((row) => {
      if (stop) return
      setNote(subscriptionNote(row))
      setPeriodEnd(row.currentPeriodEnd)
    })
    return () => {
      stop = true
    }
  }, [kind, barnId])

  const copy: DeletionCopy = deletionCopy({ kind, helperCount, subscription: note, currentPeriodEnd: periodEnd })

  function back() {
    if (busy) return
    if (step === 'confirm') {
      setStep('what')
      setTyped('')
      setMessage('')
      return
    }
    onClose()
  }

  async function confirm() {
    if (busy || !deleteWordOk(typed)) return
    setBusy(true)
    setMessage('')
    setUnavailable(false)
    const result = await deleteMyAccount(DELETE_WORD)
    if (result.ok) {
      onDeleted()
      return
    }
    setBusy(false)
    setUnavailable(result.unavailable)
    setMessage(result.message)
  }

  return (
    <Sheet
      title={copy.title}
      onClose={back}
      footer={
        step === 'what' ? (
          <div className="stack">
            <button type="button" className="btn-red" onClick={() => setStep('confirm')}>
              Continue
            </button>
            <button type="button" className="btn-quiet" onClick={onClose}>
              Keep my account
            </button>
          </div>
        ) : (
          <div className="stack">
            <button type="button" className="btn-red" disabled={busy || !deleteWordOk(typed)} onClick={() => void confirm()}>
              {busy ? 'Deleting…' : copy.confirmLabel}
            </button>
            <button type="button" className="btn-quiet" disabled={busy} onClick={onClose}>
              Keep my account
            </button>
          </div>
        )
      }
    >
      {step === 'what' ? (
        <div className="stack">
          <p className="hint">{copy.lead}</p>
          <Bullets title="What goes away" items={copy.removes} />
          <Bullets title="What we keep" items={copy.keeps} />
          {copy.subscription ? <p className="care-notes">{copy.subscription}</p> : null}
          {kind === 'primary-owner' && note === 'will-cancel' ? (
            <p className="hint">Want to cancel it yourself first? Tap Keep my account, then Cancel subscription on your Profile.</p>
          ) : null}
        </div>
      ) : (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault()
            void confirm()
          }}
        >
          <p className="hint warn">This cannot be undone.</p>
          <label className="field-wrap">
            <span>Type {DELETE_WORD} to confirm</span>
            <input
              className="field"
              type="text"
              name="confirm-delete"
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              data-1p-ignore="true"
              data-lpignore="true"
              value={typed}
              disabled={busy}
              onChange={(event) => setTyped(event.target.value)}
            />
          </label>
          {message ? <p className="hint warn">{message}</p> : null}
          {unavailable ? (
            <a className="btn-clay" href={deletionRequestMailto()}>
              Email us to delete it
            </a>
          ) : null}
        </form>
      )}
    </Sheet>
  )
}

/**
 * Public page at /delete-account. No sign-in needed. Google Play asks for a web link where someone can learn how to delete
 * their account and ask for it. Lives in the app so no website change is needed.
 */
export function DeleteAccountPage() {
  const member = deletionCopy({ kind: 'member' })
  const owner = deletionCopy({ kind: 'primary-owner', subscription: 'unknown' })
  return (
    <main className="ob delete-page">
      <div className="ob-scroll">
        <BackButton
          label="Back"
          onClick={() => {
            if (history.length > 1) history.back()
            else location.href = '/'
          }}
        />
        <Wordmark large />
        <h1>Delete your Did You Feed? account</h1>
        <p className="hint">You can delete your account yourself in the app, or ask us to do it.</p>

        <section className="clay pad">
          <h2 className="block-label">In the app (fastest)</h2>
          <ol className="del-steps">
            <li>Open Did You Feed? and sign in.</li>
            <li>Tap <strong>Profile</strong>.</li>
            <li>Tap <strong>Delete my account</strong>.</li>
            <li>Read what happens, type {DELETE_WORD}, and confirm.</li>
          </ol>
          <a className="btn-red" href="/#/profile">
            Open the app
          </a>
        </section>

        <section className="clay pad">
          <h2 className="block-label">Can't sign in?</h2>
          <p className="hint">
            Email <a href={deletionRequestMailto()}>{SUPPORT_EMAIL}</a> from the email you used for the barn, or tell us your username and barn name. Never send your password. We may ask a question to make sure it is really you.
          </p>
          <a className="btn-clay" href={deletionRequestMailto()}>
            Email a deletion request
          </a>
        </section>

        <section className="clay pad">
          <h2 className="block-label">If you are a helper</h2>
          <p className="hint">{member.lead}</p>
          <Bullets title="What goes away" items={member.removes} />
          <Bullets title="What we keep" items={member.keeps} />
        </section>

        <section className="clay pad">
          <h2 className="block-label">If you are the barn owner</h2>
          <p className="hint">{owner.lead}</p>
          <Bullets title="What goes away" items={owner.removes} />
          <Bullets title="What we keep" items={owner.keeps} />
          <p className="care-notes">{owner.subscription}</p>
        </section>

        <LegalLinks help />
      </div>
    </main>
  )
}
