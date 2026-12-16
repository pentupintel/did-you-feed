import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { loadBarnBilling } from '../data/billing'
import { loadAppleOffer, openAppleSubscriptionSettings, purchaseMonthlyBarn, restoreBarnPurchase } from '../data/revenuecat'
import { PRIVACY_URL, TERMS_URL } from '../domain/legal'
import { subscriptionLine } from '../domain/calendarMarks'
import {
  APPLE_RENEWAL_COPY,
  applePlanAction,
  storePriceLine,
  type ApplePlanAction,
  type BillingSource,
} from '../domain/storeBilling'
import { BackButton } from './chrome'

export function AppleSubscribeScreen({
  priceString,
  busy,
  error,
  note,
  onBack,
  onSubscribe,
  onRestore,
}: {
  priceString: string | null
  busy: boolean
  error: string
  note: string
  onBack: () => void
  onSubscribe: () => void
  onRestore: () => void
}) {
  return createPortal(
    <main className="apple-plan" role="dialog" aria-modal="true" aria-label="Subscribe">
      <BackButton label="Back" onClick={onBack} />
      <p className="kicker">Barn plan</p>
      <h1>Subscribe</h1>
      <p className="apple-plan-price">{storePriceLine(priceString)}</p>
      <p>Unlimited animals and helpers. One subscription for the whole barn.</p>
      <p className="hint">{APPLE_RENEWAL_COPY}</p>
      {error ? <p className="hint warn">{error}</p> : null}
      {note ? <p className="hint">{note}</p> : null}
      <button type="button" className="btn-red" disabled={busy} onClick={onSubscribe}>
        {busy ? 'Opening…' : 'Subscribe'}
      </button>
      <button type="button" className="btn-quiet" disabled={busy} onClick={onRestore}>
        Restore Purchases
      </button>
      <nav className="legal-links" aria-label="Legal">
        <a href={TERMS_URL} target="_blank" rel="noopener noreferrer">Terms of Service</a>
        <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer">Privacy Policy</a>
      </nav>
    </main>,
    document.body,
  )
}

export function AppleManageScreen({
  title,
  detail,
  busy,
  error,
  note,
  onBack,
  onManage,
  onRestore,
}: {
  title: string
  detail: string
  busy: boolean
  error: string
  note: string
  onBack: () => void
  onManage: () => void
  onRestore: () => void
}) {
  return createPortal(
    <main className="apple-plan" role="dialog" aria-modal="true" aria-label="Manage subscription">
      <BackButton label="Back" onClick={onBack} />
      <p className="kicker">Barn plan</p>
      <h1>{title}</h1>
      <p>{detail}</p>
      <p className="hint">Cancel anytime. Access stays on until the end of the period you already paid.</p>
      {error ? <p className="hint warn">{error}</p> : null}
      {note ? <p className="hint">{note}</p> : null}
      <button type="button" className="btn-red" disabled={busy} onClick={onManage}>
        {busy ? 'Opening…' : 'Manage or Cancel subscription'}
      </button>
      <button type="button" className="btn-quiet" disabled={busy} onClick={onRestore}>
        Restore Purchases
      </button>
    </main>,
    document.body,
  )
}

/** Dev-only frames for the 390 by 844 review shots. The website never links here. */
export function ApplePlanPreview({ which }: { which: 'subscribe' | 'manage' }) {
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--native-safe-top', '47px')
    root.style.setProperty('--native-safe-bottom', '34px')
    return () => {
      root.style.removeProperty('--native-safe-top')
      root.style.removeProperty('--native-safe-bottom')
    }
  }, [])
  if (which === 'manage') {
    return (
      <AppleManageScreen
        title="Active"
        detail="Renews or ends January 16, 2027."
        busy={false}
        error=""
        note=""
        onBack={() => undefined}
        onManage={() => undefined}
        onRestore={() => undefined}
      />
    )
  }
  return (
    <AppleSubscribeScreen
      priceString="$9.99"
      busy={false}
      error=""
      note=""
      onBack={() => undefined}
      onSubscribe={() => undefined}
      onRestore={() => undefined}
    />
  )
}

/** Owner subscription block for the iOS app. Stripe stays on the website. */
export function AppleBarnPlan({ barnId }: { barnId: string }) {
  const [status, setStatus] = useState<string | null>(null)
  const [source, setSource] = useState<BillingSource | null>(null)
  const [hasStripeCustomer, setHasStripeCustomer] = useState(false)
  const [periodEnd, setPeriodEnd] = useState<string | null>(null)
  const [cancelAtPeriodEnd, setCancelAtPeriodEnd] = useState(false)
  const [open, setOpen] = useState(false)
  const [priceString, setPriceString] = useState<string | null>(null)
  const [manageUrl, setManageUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => {
    void loadBarnBilling(barnId).then((loaded) => {
      if (loaded.readError) return
      setStatus(loaded.status)
      setSource(loaded.source)
      setHasStripeCustomer(loaded.hasStripeCustomer)
      setPeriodEnd(loaded.currentPeriodEnd)
      setCancelAtPeriodEnd(loaded.cancelAtPeriodEnd)
    })
  }, [barnId])

  const action: ApplePlanAction = applePlanAction({
    nativeIos: true,
    owner: true,
    status,
    source,
    hasStripeCustomer,
    now: new Date(),
  })
  if (action === 'hidden') return null

  const line = subscriptionLine({ status, currentPeriodEnd: periodEnd, cancelAtPeriodEnd })

  async function subscribe() {
    setBusy(true)
    setError('')
    setNote('')
    try {
      const result = await purchaseMonthlyBarn(barnId)
      if (result === 'purchased') setNote('Purchase received. This barn will show as paid in a moment.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That purchase did not finish. Try again.')
    }
    setBusy(false)
  }

  async function restore() {
    setBusy(true)
    setError('')
    setNote('')
    try {
      await restoreBarnPurchase(barnId)
      setNote('If this Apple ID already pays for the barn, it will show here in a moment.')
    } catch {
      setError('Purchases could not be restored. Try again.')
    }
    setBusy(false)
  }

  async function manage() {
    setBusy(true)
    setError('')
    try {
      const offer = manageUrl ? { managementUrl: manageUrl, priceString } : await loadAppleOffer(barnId)
      setManageUrl(offer.managementUrl)
      await openAppleSubscriptionSettings(offer.managementUrl)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Subscriptions are not available right now.')
    }
    setBusy(false)
  }

  return (
    <section className="clay pad">
      <h2 className="block-label">Subscription</h2>
      {action === 'subscribe' ? (
        <>
          <p className="care-notes">{storePriceLine(priceString)}</p>
          <p className="hint">Unlimited animals and helpers.</p>
          <button
            type="button"
            className="btn-red"
            onClick={() => {
              setOpen(true)
              void loadAppleOffer(barnId)
                .then((offer) => {
                  setPriceString(offer.priceString)
                  setManageUrl(offer.managementUrl)
                })
                .catch((caught: unknown) => {
                  setError(caught instanceof Error ? caught.message : 'Subscriptions are not available right now.')
                })
            }}
          >
            Subscribe
          </button>
        </>
      ) : (
        <>
          <p className="care-notes">{line.title}</p>
          <p className="hint">{line.detail}</p>
          {action === 'manage' ? (
            <button type="button" className="btn-clay" onClick={() => setOpen(true)}>
              Manage or Cancel subscription
            </button>
          ) : (
            <p className="hint">This barn is already paid. Billing stays with the barn owner.</p>
          )}
        </>
      )}
      {open && action === 'subscribe' ? (
        <AppleSubscribeScreen
          priceString={priceString}
          busy={busy}
          error={error}
          note={note}
          onBack={() => setOpen(false)}
          onSubscribe={() => void subscribe()}
          onRestore={() => void restore()}
        />
      ) : null}
      {open && action === 'manage' ? (
        <AppleManageScreen
          title={line.title}
          detail={line.detail}
          busy={busy}
          error={error}
          note={note}
          onBack={() => setOpen(false)}
          onManage={() => void manage()}
          onRestore={() => void restore()}
        />
      ) : null}
    </section>
  )
}
