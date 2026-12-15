/** Stripe live billing for one barn. No secret keys live here. */

export const STRIPE_PRICE_LOOKUP_KEY = 'did_you_feed_monthly'

const STRIPE_SECRET_PREFIXES = ['sk_test_', 'sk_live_', 'rk_test_', 'rk_live_'] as const

/** Secret and restricted keys. Publishable keys and a blank value are refused. */
export function isStripeSecretKey(key: string): boolean {
  return STRIPE_SECRET_PREFIXES.some((prefix) => key.startsWith(prefix))
}

export const STRIPE_PORTAL_CONFIGURATION = 'bpc_1UibyKREJ8XJ1FFt5V7S65JS'
/** Jan 1 2027 00:00 America/New_York. December signups trial until this instant. */
export const TRIAL_END_UNIX = 1798779600
const TRIAL_MIN_SECONDS = 48 * 60 * 60

export const BILLING_STATUSES = ['trialing', 'active', 'past_due', 'canceled', 'unpaid', 'incomplete'] as const
export type BillingStatus = (typeof BILLING_STATUSES)[number]
export type BillingAccess = 'full' | 'view-only'

export interface BillingWrite {
  barnId: string | null
  customerId: string | null
  subscriptionId: string | null
  status: BillingStatus | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean | null
}

export interface BillingRow {
  barnId: string
  customerId: string | null
  subscriptionId: string | null
  status: BillingStatus | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  updatedAt: string
}

/**
 * Before Jan 1 2027, a barn that is not already paying cannot open Checkout or the portal.
 * After that date, billing is reachable again.
 */
export function checkoutReachable(now: Date, status: string | null | undefined): boolean {
  if (trialEndForSignup(now) == null) return true
  return status === 'trialing' || status === 'active'
}

/** Trial through Jan 1 2027 ET. On or after that instant, checkout has no trial. */
export function trialEndForSignup(now: Date): number | null {
  const nowSec = Math.floor(now.getTime() / 1000)
  if (nowSec >= TRIAL_END_UNIX) return null
  return TRIAL_END_UNIX
}

/**
 * Stripe rejects a trial_end less than 48 hours away.
 * Before that window the signup still uses Jan 1 2027. Inside it, omit the trial.
 */
export function trialEndParam(now: Date): number | undefined {
  const end = trialEndForSignup(now)
  if (end == null) return undefined
  const nowSec = Math.floor(now.getTime() / 1000)
  if (end < nowSec + TRIAL_MIN_SECONDS) return undefined
  return end
}

export function readBillingEnforce(value: string | undefined | null): boolean {
  return value === 'true'
}

/** trialing and active can edit. Failed billing is view-only. A missing row stays open unless enforcement is on. */
export function billingAccess(input: {
  status: string | null | undefined
  hasRow: boolean
  enforce: boolean
}): BillingAccess {
  if (input.status === 'trialing' || input.status === 'active') return 'full'
  if (
    input.status === 'past_due' ||
    input.status === 'unpaid' ||
    input.status === 'canceled' ||
    input.status === 'incomplete'
  ) {
    return 'view-only'
  }
  if (!input.hasRow && !input.enforce) return 'full'
  if (!input.enforce && !input.status) return 'full'
  return 'view-only'
}

/**
 * Who may receive a phone alert.
 * Enforcement on uses the same full-access rule as the app.
 * Enforcement off (the December launch) still alerts a barn with no billing row
 * until Jan 1 2027 ET, and only skips a canceled subscription after its period ends.
 */
export function pushAlertsOpen(input: {
  deleted: boolean
  enforce: boolean
  hasRow: boolean
  status: string | null | undefined
  currentPeriodEnd: string | null
  now: Date
}): boolean {
  if (input.deleted) return false
  if (input.enforce) {
    return billingAccess({ status: input.status, hasRow: input.hasRow, enforce: true }) === 'full'
  }
  if (input.status === 'canceled') {
    const end = input.currentPeriodEnd ? new Date(input.currentPeriodEnd).getTime() : Number.NaN
    return Number.isFinite(end) && end > input.now.getTime()
  }
  if (!input.hasRow || !input.status) return input.now.getTime() < TRIAL_END_UNIX * 1000
  return true
}

/** Owner prompt when the barn is not in a paid or trial subscription. */
export function needsFreeMonth(status: string | null | undefined): boolean {
  return status !== 'trialing' && status !== 'active'
}

/**
 * While a fresh barn_billing read is in flight, the card stays hidden.
 * A remembered trial or active subscription can stand in so a returning barn does not wait.
 * A remembered empty row must not. That stale "none" is what flashes the card before the read.
 */
export function billingSeedWhileLoading(cached: { hasRow: boolean; status: string | null } | null): {
  loaded: boolean
  hasRow: boolean
  status: string | null
  readError: boolean
} {
  if (cached?.hasRow && (cached.status === 'trialing' || cached.status === 'active')) {
    return { loaded: true, hasRow: true, status: cached.status, readError: false }
  }
  return { loaded: false, hasRow: false, status: null, readError: false }
}

export type BillingCardPhase = 'unknown' | 'loading' | 'ready' | 'error'

/**
 * A billing record belongs to one barn. A result for no barn, or for a different barn, is not loaded.
 */
export function billingPhaseForBarn(input: {
  barnId: string | null
  sessionKnown: boolean
  record: { barnId: string; phase: BillingCardPhase } | null
}): BillingCardPhase {
  if (!input.sessionKnown || !input.barnId) return 'unknown'
  if (!input.record || input.record.barnId !== input.barnId) return 'loading'
  return input.record.phase
}

/**
 * The card appears only after this barn's read succeeded and the status is not a trial or a paid plan.
 * Loading, an unknown barn, and a failed read render nothing.
 */
export function showFreeMonthCard(input: {
  phase: BillingCardPhase
  configured: boolean
  barnId: string | null
  manages: boolean
  hasRow: boolean
  status: string | null | undefined
}): boolean {
  if (input.phase !== 'ready') return false
  return offerFreeMonth({
    loaded: true,
    configured: input.configured,
    barnId: input.barnId,
    manages: input.manages,
    readError: false,
    hasRow: input.hasRow,
    status: input.status,
  })
}

/** A remembered trial or active plan can hide the card on the next open. A remembered empty row cannot show it. */
export function coveredBillingMemory(
  cached: { userId?: string; barnId?: string; hasRow?: boolean; status?: string | null } | null,
  userId: string | null,
  barnId: string | null,
): { hasRow: true; status: 'trialing' | 'active' } | null {
  if (!cached || !userId || !barnId) return null
  if (cached.userId !== userId || cached.barnId !== barnId || !cached.hasRow) return null
  if (cached.status !== 'trialing' && cached.status !== 'active') return null
  return { hasRow: true, status: cached.status }
}

/**
 * The free-month card is only for a successful read that is not trialing or active.
 * A permission error or a failed read is not "no subscription."
 */
export function offerFreeMonth(input: {
  loaded: boolean
  configured: boolean
  barnId: string | null
  manages: boolean
  readError: boolean
  hasRow: boolean
  status: string | null | undefined
}): boolean {
  if (!input.loaded || !input.configured || !input.barnId || !input.manages || input.readError) return false
  if (!input.hasRow) return true
  return needsFreeMonth(input.status)
}

export function checkoutStepTitle(status: string | null | undefined): string {
  if (status === 'past_due' || status === 'unpaid' || status === 'canceled' || status === 'incomplete') {
    return 'Update billing'
  }
  return 'Start your free month'
}

/** The public app is always allowed, even when APP_ORIGINS still lists an older host. */
export const LIVE_APP_ORIGINS = ['https://app.didyoufeed.com'] as const

export function allowedOrigin(candidate: string, allowlist: string): string | null {
  let origin: string
  try {
    const url = new URL(candidate)
    origin = url.origin
  } catch {
    return null
  }
  if (candidate !== origin && candidate !== `${origin}/`) return null
  const allowed = new Set([
    ...LIVE_APP_ORIGINS,
    ...allowlist
      .split(',')
      .map((item) => item.trim().replace(/\/$/, ''))
      .filter(Boolean),
  ])
  return allowed.has(origin) ? origin : null
}

/** Friendly prefix plus the function's own error and HTTP status. */
export function billingFailureText(status: number | null, errorText: string | null): string {
  const detail = errorText?.trim() ?? ''
  if (status && detail) return `Billing is not available right now (${status}): ${detail}`
  if (status) return `Billing is not available right now (${status}).`
  if (detail) return `Billing is not available right now: ${detail}`
  return 'Billing is not available right now.'
}

/** A live key cannot see a customer created in test mode. Start a new one. */
export function stripeCustomerMissing(message: string): boolean {
  return /no such customer/i.test(message)
}

/**
 * A barn_billing status of trialing or active is not proof.
 * Skip Checkout only when this Stripe key can see that subscription.
 */
export function checkoutAlreadyLive(input: {
  liveSubscription: { status: 'trialing' | 'active' } | null
  customerMissing: boolean
}): boolean {
  if (input.customerMissing || !input.liveSubscription) return false
  return input.liveSubscription.status === 'trialing' || input.liveSubscription.status === 'active'
}

/** A missing Stripe customer opens the free-month step. Other portal failures stay errors. */
export function portalFailure(message: string): { status: 200; error: 'no_customer' } | { status: 502; error: string } {
  if (stripeCustomerMissing(message)) return { status: 200, error: 'no_customer' }
  return { status: 502, error: message }
}

export const CORS_ALLOW_HEADERS = 'authorization, x-client-info, apikey, content-type'
export const CORS_ALLOW_METHODS = 'POST, OPTIONS'

/** Reflect the request Origin only when it is on the allowlist. Otherwise omit Allow-Origin. */
export function corsAllowOrigin(requestOrigin: string | null, allowlist: string): string | null {
  if (!requestOrigin) return null
  return allowedOrigin(requestOrigin, allowlist) ? requestOrigin : null
}

export function corsHeaderMap(requestOrigin: string | null, allowlist: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS,
    'Access-Control-Allow-Methods': CORS_ALLOW_METHODS,
    Vary: 'Origin',
  }
  const allow = corsAllowOrigin(requestOrigin, allowlist)
  if (allow) headers['Access-Control-Allow-Origin'] = allow
  return headers
}

/** A portal call with no Stripe customer should show the free-month step, not the raw error. */
export function portalNextStep(body: { url?: string; error?: string } | null | undefined): 'open' | 'free-month' | 'unavailable' {
  if (body?.url) return 'open'
  if (body?.error === 'no_customer') return 'free-month'
  return 'unavailable'
}

/** Event barn id, then the barn_billing row for that Stripe customer, then the subscription row. */
export function resolveWebhookBarnId(input: {
  eventBarnId: string | null
  customerBarnId: string | null
  subscriptionBarnId: string | null
}): string | null {
  return input.eventBarnId || input.customerBarnId || input.subscriptionBarnId || null
}

export function missingBarnMessage(eventId: string | undefined, eventType: string | undefined): string {
  return `stripe-webhook: no barn for event ${eventId || 'unknown'} (${eventType || 'unknown'})`
}

export function checkoutReturnUrls(origin: string): { successUrl: string; cancelUrl: string } {
  return {
    successUrl: `${origin}/#/today`,
    cancelUrl: `${origin}/#/profile`,
  }
}

export function normalizeStripeStatus(value: string | null): BillingStatus | null {
  if (value === 'incomplete_expired') return 'canceled'
  if (value === 'paused') return 'past_due'
  if (value && (BILLING_STATUSES as readonly string[]).includes(value)) return value as BillingStatus
  return null
}

type StripeObject = Record<string, unknown>

function idOf(value: unknown): string | null {
  if (typeof value === 'string' && value) return value
  if (value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string') {
    return (value as { id: string }).id
  }
  return null
}

function barnFrom(object: StripeObject): string | null {
  const meta = object.metadata
  if (meta && typeof meta === 'object') {
    const barnId = (meta as { barn_id?: unknown }).barn_id
    if (typeof barnId === 'string' && barnId) return barnId
  }
  return idOf(object.client_reference_id)
}

function unixToIso(value: unknown): string | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value ? Number(value) : NaN
  if (!Number.isFinite(n) || n <= 0) return null
  return new Date(n * 1000).toISOString()
}

function periodEnd(object: StripeObject): string | null {
  const direct = unixToIso(object.current_period_end)
  if (direct) return direct
  const items = object.items as { data?: Array<{ current_period_end?: unknown }> } | undefined
  return unixToIso(items?.data?.[0]?.current_period_end)
}

/** Map one Stripe event onto a barn billing write. Unknown events return null. The same event maps the same way twice. */
export function mapStripeEvent(event: { type?: unknown; data?: { object?: StripeObject } }): BillingWrite | null {
  const type = typeof event.type === 'string' ? event.type : ''
  const object = event.data?.object
  if (!object || typeof object !== 'object') return null

  if (type === 'checkout.session.completed') {
    return {
      barnId: barnFrom(object),
      customerId: idOf(object.customer),
      subscriptionId: idOf(object.subscription),
      status: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: null,
    }
  }

  if (
    type === 'customer.subscription.created' ||
    type === 'customer.subscription.updated' ||
    type === 'customer.subscription.deleted'
  ) {
    const deleted = type === 'customer.subscription.deleted'
    return {
      barnId: barnFrom(object),
      customerId: idOf(object.customer),
      subscriptionId: idOf(object.id),
      status: deleted ? 'canceled' : normalizeStripeStatus(typeof object.status === 'string' ? object.status : null),
      currentPeriodEnd: periodEnd(object),
      cancelAtPeriodEnd: deleted ? false : Boolean(object.cancel_at_period_end),
    }
  }

  if (type === 'invoice.payment_failed') {
    const retriesLeft = object.next_payment_attempt != null && object.next_payment_attempt !== ''
    return {
      barnId: barnFrom(object),
      customerId: idOf(object.customer),
      subscriptionId: idOf(object.subscription),
      status: retriesLeft ? 'past_due' : 'unpaid',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: null,
    }
  }

  if (type === 'invoice.paid') {
    const amount = typeof object.amount_paid === 'number' ? object.amount_paid : 0
    return {
      barnId: barnFrom(object),
      customerId: idOf(object.customer),
      subscriptionId: idOf(object.subscription),
      status: amount > 0 ? 'active' : null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: null,
    }
  }

  return null
}

/** Copy a Stripe subscription onto a checkout or invoice write. A trial stays trialing. */
export function absorbSubscription(patch: BillingWrite, subscription: StripeObject | null | undefined): BillingWrite {
  if (!subscription) return patch
  const status = normalizeStripeStatus(typeof subscription.status === 'string' ? subscription.status : null)
  return {
    barnId: patch.barnId ?? barnFrom(subscription),
    customerId: patch.customerId ?? idOf(subscription.customer),
    subscriptionId: patch.subscriptionId ?? idOf(subscription.id),
    status: patch.status ?? status,
    currentPeriodEnd: patch.currentPeriodEnd ?? periodEnd(subscription),
    cancelAtPeriodEnd:
      patch.cancelAtPeriodEnd ?? (typeof subscription.cancel_at_period_end === 'boolean' ? subscription.cancel_at_period_end : null),
  }
}

/**
 * Columns for an upsert. Null status is left out so a checkout event cannot
 * wipe trialing when it is saved before or after the subscription event.
 */
export function billingUpsertPayload(patch: BillingWrite, updatedAt: string): Record<string, string | boolean> | null {
  if (!patch.barnId) return null
  const payload: Record<string, string | boolean> = {
    barn_id: patch.barnId,
    updated_at: updatedAt,
  }
  if (patch.customerId) payload.stripe_customer_id = patch.customerId
  if (patch.subscriptionId) payload.stripe_subscription_id = patch.subscriptionId
  if (patch.status) payload.status = patch.status
  if (patch.currentPeriodEnd) payload.current_period_end = patch.currentPeriodEnd
  if (patch.cancelAtPeriodEnd != null) payload.cancel_at_period_end = patch.cancelAtPeriodEnd
  return payload
}

/** A Stripe customer that is already trialing or active must not start a second subscription. */
export function coveredSubscriptionStatus(statuses: readonly (string | null | undefined)[]): 'trialing' | 'active' | null {
  if (statuses.includes('trialing')) return 'trialing'
  if (statuses.includes('active')) return 'active'
  return null
}

/** Merge a webhook write onto the current row. Null fields do not erase a value already stored. */
export function applyBillingPatch(current: BillingRow | null, patch: BillingWrite, updatedAt: string): BillingRow | null {
  const barnId = patch.barnId ?? current?.barnId ?? null
  if (!barnId) return null
  return {
    barnId,
    customerId: patch.customerId ?? current?.customerId ?? null,
    subscriptionId: patch.subscriptionId ?? current?.subscriptionId ?? null,
    status: patch.status ?? current?.status ?? null,
    currentPeriodEnd: patch.currentPeriodEnd ?? current?.currentPeriodEnd ?? null,
    cancelAtPeriodEnd: patch.cancelAtPeriodEnd ?? current?.cancelAtPeriodEnd ?? false,
    updatedAt,
  }
}

function hexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message))
  return [...new Uint8Array(mac)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function signStripePayload(payload: string, secret: string, timestamp: number): Promise<string> {
  const hex = await hmacHex(secret, `${timestamp}.${payload}`)
  return `t=${timestamp},v1=${hex}`
}

/** Stripe-Signature over the raw body. Rejects a stale timestamp or a body that does not match. */
export async function stripeSignatureValid(
  payload: string,
  header: string,
  secret: string,
  nowSec: number,
  toleranceSec = 300,
): Promise<boolean> {
  if (!payload || !header || !secret) return false
  const parts = header.split(',').map((item) => item.trim())
  const timestamp = parts.find((item) => item.startsWith('t='))?.slice(2)
  const signatures = parts.filter((item) => item.startsWith('v1=')).map((item) => item.slice(3))
  if (!timestamp || signatures.length === 0) return false
  const stamp = Number(timestamp)
  if (!Number.isFinite(stamp) || Math.abs(nowSec - stamp) > toleranceSec) return false
  const expected = await hmacHex(secret, `${timestamp}.${payload}`)
  return signatures.some((signature) => hexEqual(signature, expected))
}
