import { checkoutReachable } from './billing'

/** RevenueCat entitlement for the paid barn. One subscription covers the whole barn. */
export const BARN_ENTITLEMENT = 'barn_access'

/** Current offering package. The App Store product and the Test Store product both sit on this package. */
export const MONTHLY_PACKAGE_ID = '$rc_monthly'

export const APPLE_MONTHLY_PRODUCT = 'didyoufeed_barn_monthly'

/** RevenueCat Test Store product on the same package, used for sandbox checks. */
export const TEST_STORE_PRODUCT = 'monthly'

/** Apple's subscription page when RevenueCat has no management link yet. */
export const APPLE_SUBSCRIPTIONS_URL = 'https://apps.apple.com/account/subscriptions'

export const BILLING_SOURCES = ['stripe', 'app_store', 'play_store'] as const
export type BillingSource = (typeof BILLING_SOURCES)[number]

const BARN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export type ApplePlanAction = 'hidden' | 'subscribe' | 'manage' | 'status'

/**
 * What the iOS app shows the barn owner.
 * The website never reaches this. A Stripe-paid barn is status only: no second purchase, no web checkout.
 * Before Jan 1 2027 an unpaid barn stays hidden, same as checkout on the website.
 */
export function applePlanAction(input: {
  nativeIos: boolean
  owner: boolean
  status: string | null | undefined
  source: BillingSource | null
  hasStripeCustomer: boolean
  now: Date
}): ApplePlanAction {
  if (!input.nativeIos || !input.owner) return 'hidden'
  const paid = input.status === 'trialing' || input.status === 'active'
  const store = input.source === 'app_store' || input.source === 'play_store'
  if (store && (paid || input.status === 'past_due' || input.status === 'canceled')) return 'manage'
  if (input.source === 'stripe' || input.hasStripeCustomer) {
    if (paid || input.status === 'past_due' || input.status === 'unpaid' || input.status === 'canceled') return 'status'
  }
  if (paid) return 'status'
  if (!checkoutReachable(input.now, input.status)) return 'hidden'
  return 'subscribe'
}

/** Store price, then the rest of the sentence. A missing price falls back to the US price. */
export function storePriceLine(priceString: string | null | undefined): string {
  const price = priceString?.trim() || '$9.99'
  return `${price}/month for the whole barn`
}

export const APPLE_RENEWAL_COPY =
  'Payment is charged to your Apple ID at confirmation. The subscription renews automatically unless you cancel at least 24 hours before the end of the period. You can cancel anytime.'

export function managementUrl(url: string | null | undefined): string {
  const value = url?.trim() ?? ''
  if (value.startsWith('https://')) return value
  return APPLE_SUBSCRIPTIONS_URL
}

/** Compare the webhook Authorization header without stopping at the first difference. */
export function revenueCatAuthorized(header: string | null | undefined, secret: string): boolean {
  const given = header?.trim() ?? ''
  const expected = secret.trim()
  if (!expected || !given) return false
  const candidates = expected.toLowerCase().startsWith('bearer ') ? [expected] : [expected, `Bearer ${expected}`]
  return candidates.some((candidate) => secretEqual(given, candidate))
}

function secretEqual(given: string, expected: string): boolean {
  const a = new TextEncoder().encode(given)
  const b = new TextEncoder().encode(expected)
  const length = Math.max(a.length, b.length)
  let diff = a.length === b.length ? 0 : 1
  for (let i = 0; i < length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0)
  return diff === 0
}

export type StoreName = 'app_store' | 'play_store'

/** Apple and Google store events only. Stripe events sent to this webhook are ignored. */
export function storeFromRevenueCat(store: string | null | undefined): StoreName | null {
  if (store === 'APP_STORE' || store === 'MAC_APP_STORE' || store === 'TEST_STORE') return 'app_store'
  if (store === 'PLAY_STORE') return 'play_store'
  return null
}

export function isBarnPurchase(input: { productId?: string | null; entitlementIds?: readonly string[] | null }): boolean {
  if (input.entitlementIds?.includes(BARN_ENTITLEMENT)) return true
  const product = input.productId?.trim() ?? ''
  return product === APPLE_MONTHLY_PRODUCT || product === TEST_STORE_PRODUCT
}

export function barnIdFromAppUser(value: string | null | undefined): string | null {
  const id = value?.trim() ?? ''
  return BARN_ID.test(id) ? id : null
}

export interface StoreBillingWrite {
  barnId: string
  eventId: string
  eventType: string
  source: StoreName
  status: 'active' | 'past_due' | 'canceled'
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  productId: string | null
  transactionId: string | null
}

export type RevenueCatDecision =
  | { kind: 'ignore' }
  | { kind: 'duplicate' }
  | { kind: 'write'; write: StoreBillingWrite }
  | { kind: 'skip-stripe'; eventId: string; barnId: string; eventType: string; source: StoreName }

interface RevenueCatEventShape {
  id?: unknown
  type?: unknown
  app_user_id?: unknown
  original_app_user_id?: unknown
  product_id?: unknown
  entitlement_ids?: unknown
  expiration_at_ms?: unknown
  store?: unknown
  cancel_reason?: unknown
  transaction_id?: unknown
  original_transaction_id?: unknown
}

function asEvent(body: unknown): RevenueCatEventShape | null {
  if (!body || typeof body !== 'object') return null
  const event = (body as { event?: unknown }).event
  if (!event || typeof event !== 'object') return null
  return event as RevenueCatEventShape
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function periodEnd(value: unknown): string | null {
  const ms = typeof value === 'number' ? value : typeof value === 'string' && value ? Number(value) : Number.NaN
  if (!Number.isFinite(ms) || ms <= 0) return null
  return new Date(ms).toISOString()
}

/**
 * Map one RevenueCat webhook body onto a barn write.
 * The same event maps the same way twice. Stripe store events and unknown users are ignored.
 */
export function decideRevenueCatEvent(body: unknown, seenEventIds: ReadonlySet<string> = new Set()): RevenueCatDecision {
  const event = asEvent(body)
  if (!event) return { kind: 'ignore' }
  const eventType = text(event.type)
  const eventId = text(event.id)
  if (!eventType || !eventId) return { kind: 'ignore' }
  if (eventType === 'TEST') return { kind: 'ignore' }
  const source = storeFromRevenueCat(text(event.store))
  if (!source) return { kind: 'ignore' }
  const entitlements = Array.isArray(event.entitlement_ids)
    ? event.entitlement_ids.filter((item): item is string => typeof item === 'string')
    : []
  if (!isBarnPurchase({ productId: text(event.product_id), entitlementIds: entitlements })) return { kind: 'ignore' }
  const barnId = barnIdFromAppUser(text(event.app_user_id)) ?? barnIdFromAppUser(text(event.original_app_user_id))
  if (!barnId) return { kind: 'ignore' }
  if (seenEventIds.has(eventId)) return { kind: 'duplicate' }
  const mapped = mapStoreEventType(eventType, text(event.cancel_reason))
  if (!mapped) return { kind: 'ignore' }
  return {
    kind: 'write',
    write: {
      barnId,
      eventId,
      eventType,
      source,
      status: mapped.status,
      currentPeriodEnd: periodEnd(event.expiration_at_ms),
      cancelAtPeriodEnd: mapped.cancelAtPeriodEnd,
      productId: text(event.product_id),
      transactionId: text(event.original_transaction_id) ?? text(event.transaction_id),
    },
  }
}

function mapStoreEventType(
  eventType: string,
  cancelReason: string | null,
): { status: StoreBillingWrite['status']; cancelAtPeriodEnd: boolean } | null {
  if (
    eventType === 'INITIAL_PURCHASE' ||
    eventType === 'RENEWAL' ||
    eventType === 'UNCANCELLATION' ||
    eventType === 'PRODUCT_CHANGE' ||
    eventType === 'SUBSCRIPTION_EXTENDED' ||
    eventType === 'NON_RENEWING_PURCHASE' ||
    eventType === 'TEMPORARY_ENTITLEMENT_GRANT'
  ) {
    return { status: 'active', cancelAtPeriodEnd: false }
  }
  if (eventType === 'BILLING_ISSUE') return { status: 'past_due', cancelAtPeriodEnd: false }
  if (eventType === 'CANCELLATION') {
    if (cancelReason === 'BILLING_ERROR') return { status: 'past_due', cancelAtPeriodEnd: false }
    return { status: 'active', cancelAtPeriodEnd: true }
  }
  if (eventType === 'EXPIRATION') return { status: 'canceled', cancelAtPeriodEnd: false }
  if (eventType === 'SUBSCRIPTION_PAUSED') return { status: 'past_due', cancelAtPeriodEnd: false }
  return null
}

/** A live Stripe subscription is left alone. An App Store expiration must not turn it off. */
export function storeEventWouldClobberStripe(current: { source: string | null; status: string | null } | null): boolean {
  if (!current) return false
  if (current.source !== 'stripe') return false
  return current.status === 'trialing' || current.status === 'active'
}

export function storeBillingUpsert(write: StoreBillingWrite, updatedAt: string): Record<string, string | boolean> {
  const payload: Record<string, string | boolean> = {
    barn_id: write.barnId,
    billing_source: write.source,
    status: write.status,
    cancel_at_period_end: write.cancelAtPeriodEnd,
    updated_at: updatedAt,
  }
  if (write.currentPeriodEnd) payload.current_period_end = write.currentPeriodEnd
  if (write.productId) payload.store_product_id = write.productId
  if (write.transactionId) payload.store_transaction_id = write.transactionId
  return payload
}

export function billingSourceColumnMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  if (error.code === '42703' || error.code === 'PGRST204') return true
  return /billing_source/i.test(error.message ?? '')
}

export function readBillingSource(value: unknown): BillingSource {
  return value === 'app_store' || value === 'play_store' || value === 'stripe' ? value : 'stripe'
}
