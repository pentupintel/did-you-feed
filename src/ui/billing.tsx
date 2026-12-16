import { useEffect, useState } from 'react'
import { checkoutStepTitle, trialEndForSignup } from '../domain/billing'
import { localDate } from '../domain/dates'
import { trialClock, trialDismissedToday } from '../domain/trialNotice'
import { loadBarnBilling, openCheckout, openPortal } from '../data/billing'
import { appleBillingEnabled } from '../native/runtime'
import { subscriptionLine } from '../domain/calendarMarks'
import { BackButton } from './chrome'

export function FreeMonthOffer({ barnId, status }: { barnId: string; status: string | null }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const title = checkoutStepTitle(status)
  const trial = trialEndForSignup(new Date()) != null
  const fixing = title !== 'Start your free month'
  if (trial && !fixing) return null

  async function start() {
    setBusy(true)
    setError('')
    if (fixing) {
      const result = await openPortal(barnId)
      if (result.kind === 'message') setError(result.message)
      if (result.kind !== 'redirect') setBusy(false)
      return
    }
    const message = await openCheckout(barnId)
    if (message) setError(message)
    setBusy(false)
  }

  return (
    <section className="clay pad free-month">
      <h2>{title}</h2>
      <p>
        {trial && !fixing
          ? 'December is free. The barn is $9.99 a month after January 1, 2027. A card is saved now and is not charged until then.'
          : 'The barn is $9.99 a month. Update the card to keep checking chores off.'}
      </p>
      {error ? <p className="hint warn">{error}</p> : null}
      <button type="button" className="btn-red" disabled={busy} onClick={() => void start()}>
        {busy ? 'Opening…' : title}
      </button>
    </section>
  )
}

const TRIAL_DISMISS = 'dyf-trial-popup'

export function TrialNotice({
  owner,
  barnId,
  hasRow,
  status,
  currentPeriodEnd,
}: {
  owner: boolean
  barnId: string
  hasRow: boolean
  status: string | null
  currentPeriodEnd: string | null
}) {
  const clock = trialClock({ now: new Date(), hasRow, status, currentPeriodEnd })
  const today = localDate()
  const [hidden, setHidden] = useState(() => {
    try {
      return trialDismissedToday(localStorage.getItem(TRIAL_DISMISS), today)
    } catch {
      return false
    }
  })
  const [busy, setBusy] = useState(false)
  if (!clock.banner) return null
  const apple = appleBillingEnabled()
  const ownerText = apple
    ? `Your free month ends ${clock.label}. Subscribe in the app to keep your barn going.`
    : `Your free month ends ${clock.label}. Add a card to keep your barn going.`
  const memberText = apple
    ? `The free month for this barn ends ${clock.label}. The owner can subscribe in the app to keep it going.`
    : `The free month for this barn ends ${clock.label}. The owner can add a card to keep it going.`

  async function subscribe() {
    setBusy(true)
    const message = await openCheckout(barnId)
    if (message) setBusy(false)
  }

  return (
    <>
      <section className="clay pad free-month">
        <p>{owner ? ownerText : memberText}</p>
        {owner && !apple ? (
          <button type="button" className="btn-red" disabled={busy} onClick={() => void subscribe()}>
            {busy ? 'Opening…' : 'Subscribe'}
          </button>
        ) : null}
        {owner && apple ? (
          <button type="button" className="btn-red" onClick={() => { location.hash = '#/profile' }}>
            Subscription
          </button>
        ) : null}
      </section>
      {owner && clock.popup && !hidden ? (
        <section className="clay pad free-month" role="dialog" aria-label="Free month ending">
          <BackButton
            label="Back"
            onClick={() => {
              try {
                localStorage.setItem(TRIAL_DISMISS, today)
              } catch {
                /* private mode */
              }
              setHidden(true)
            }}
          />
          <p>{ownerText}</p>
          <button
            type="button"
            className="btn-quiet"
            onClick={() => {
              try {
                localStorage.setItem(TRIAL_DISMISS, today)
              } catch {
                /* private mode */
              }
              setHidden(true)
            }}
          >
            Not today
          </button>
        </section>
      ) : null}
    </>
  )
}

export function BillingButton({ barnId, label }: { barnId: string; label: string }) {
  if (appleBillingEnabled()) {
    return (
      <button type="button" className="btn-clay" onClick={() => { location.hash = '#/profile' }}>
        {label}
      </button>
    )
  }
  return <StripeBillingButton barnId={barnId} label={label} />
}

function StripeBillingButton({ barnId, label }: { barnId: string; label: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [freeMonth, setFreeMonth] = useState(false)

  async function open() {
    setBusy(true)
    setError('')
    const result = await openPortal(barnId)
    if (result.kind === 'free-month') {
      setFreeMonth(true)
      setBusy(false)
      return
    }
    if (result.kind === 'message') {
      setError(result.message)
      setBusy(false)
    }
  }

  if (freeMonth) return <FreeMonthOffer barnId={barnId} status={null} />

  return (
    <>
      <button type="button" className="btn-clay" disabled={busy} onClick={() => void open()}>
        {busy ? 'Opening…' : label}
      </button>
      {error ? <p className="hint warn">{error}</p> : null}
    </>
  )
}

/** Primary owner only. Opens the existing customer portal on the cancel step. */
export function SubscriptionCard({ barnId }: { barnId: string }) {
  const [row, setRow] = useState<{ status: string | null; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void loadBarnBilling(barnId).then((loaded) => {
      if (!loaded.readError) setRow(loaded)
    })
  }, [barnId])
  const line = subscriptionLine({
    status: row?.status ?? null,
    currentPeriodEnd: row?.currentPeriodEnd ?? null,
    cancelAtPeriodEnd: row?.cancelAtPeriodEnd === true,
  })
  return (
    <section className="clay pad">
      <h2 className="block-label">Subscription</h2>
      <p className="care-notes">{line.title}</p>
      <p className="hint">{line.detail}</p>
      {error ? <p className="hint warn">{error}</p> : null}
      {confirm ? (
        <>
          <BackButton label="Back" onClick={() => setConfirm(false)} />
          <p className="hint warn">Cancel this subscription? Access stays on until the date above, then it will not renew.</p>
          <button
            type="button"
            className="btn-red"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              setError('')
              void openPortal(barnId, 'cancel').then((result) => {
                if (result.kind === 'message') setError(result.message)
                if (result.kind !== 'redirect') setBusy(false)
              })
            }}
          >
            {busy ? 'Opening…' : 'Confirm cancel'}
          </button>
        </>
      ) : (
        <button type="button" className="btn-quiet" onClick={() => setConfirm(true)}>Cancel subscription</button>
      )}
      {row?.cancelAtPeriodEnd ? (
        <button type="button" className="btn-clay" disabled={busy} onClick={() => void openPortal(barnId).then((result) => {
          if (result.kind === 'message') setError(result.message)
        })}>
          Keep subscription
        </button>
      ) : null}
    </section>
  )
}
