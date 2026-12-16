import { useState } from 'react'
import { signOut } from '../data/remote'
import { openCheckout } from '../data/billing'
import { trialEndForSignup } from '../domain/billing'
import { appleBillingEnabled } from '../native/runtime'
import { AppleBarnPlan } from '../ui/ApplePlan'
import { Wordmark } from '../ui/chrome'

export function PausedBarn({
  owner,
  barnId,
  onBilling,
  onSignedOut,
}: {
  owner: boolean
  barnId: string | null
  onBilling?: () => void
  onSignedOut?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function subscribe() {
    if (!barnId) {
      onBilling?.()
      return
    }
    setBusy(true)
    setError('')
    const message = await openCheckout(barnId)
    if (message) {
      setError(message)
      setBusy(false)
    }
  }

  async function leave() {
    await signOut()
    onSignedOut?.()
  }

  if (!owner) {
    return (
      <main className="ob paused-barn">
        <div className="ob-scroll">
          <Wordmark large />
          <h1>This barn is paused.</h1>
          <p>Ask the barn owner to subscribe to keep using Did You Feed?</p>
          <button type="button" className="btn-quiet" onClick={() => void leave()}>
            Sign out
          </button>
        </div>
      </main>
    )
  }

  return (
    <main className="ob paused-barn">
      <div className="ob-scroll">
        <Wordmark large />
        <h1>Your free month has ended.</h1>
        <p>
          {appleBillingEnabled()
            ? 'Subscribe to keep your barn going. Your horses and history are saved.'
            : 'Add a card to keep your barn going. Your horses and history are saved.'}
        </p>
        {error ? <p className="hint warn">{error}</p> : null}
        {appleBillingEnabled() && barnId && trialEndForSignup(new Date()) == null ? (
          <AppleBarnPlan barnId={barnId} />
        ) : trialEndForSignup(new Date()) == null ? (
          <button type="button" className="btn-red" disabled={busy} onClick={() => void subscribe()}>
            {busy ? 'Opening…' : 'Subscribe'}
          </button>
        ) : (
          <p>{appleBillingEnabled() ? 'No subscription is needed until January 1, 2027.' : 'No card is needed until January 1, 2027.'}</p>
        )}
        <button type="button" className="btn-quiet" onClick={() => void leave()}>
          Sign out
        </button>
        {onBilling ? (
          <button type="button" className="btn-quiet" onClick={onBilling}>
            Billing
          </button>
        ) : null}
        <p>
          <a href="mailto:hello@didyoufeed.com">Contact support</a>
        </p>
      </div>
    </main>
  )
}
