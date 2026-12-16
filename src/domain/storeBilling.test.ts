import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { TRIAL_END_UNIX } from './billing'
import {
  APPLE_MONTHLY_PRODUCT,
  BARN_ENTITLEMENT,
  MONTHLY_PACKAGE_ID,
  applePlanAction,
  billingSourceColumnMissing,
  decideRevenueCatEvent,
  managementUrl,
  revenueCatAuthorized,
  storeBillingUpsert,
  storeEventWouldClobberStripe,
  storeFromRevenueCat,
  storePriceLine,
} from './storeBilling'

const BARN = 'edfeca86-c7a0-42c5-8303-5a3f2dc87b35'
const AFTER = new Date((TRIAL_END_UNIX + 86_400) * 1000)
const BEFORE = new Date((TRIAL_END_UNIX - 86_400) * 1000)

function event(overrides: Record<string, unknown> = {}) {
  return {
    event: {
      id: 'evt_1',
      type: 'INITIAL_PURCHASE',
      app_user_id: BARN,
      product_id: APPLE_MONTHLY_PRODUCT,
      entitlement_ids: [BARN_ENTITLEMENT],
      expiration_at_ms: 1_800_000_000_000,
      store: 'APP_STORE',
      original_transaction_id: '1000001',
      ...overrides,
    },
  }
}

describe('who can subscribe on iOS', () => {
  const base = { nativeIos: true, owner: true, source: null, hasStripeCustomer: false, now: AFTER }

  it('shows subscribe only to the barn owner, and only inside the iOS app', () => {
    expect(applePlanAction({ ...base, status: null })).toBe('subscribe')
    expect(applePlanAction({ ...base, owner: false, status: null })).toBe('hidden')
    expect(applePlanAction({ ...base, nativeIos: false, status: null })).toBe('hidden')
  })

  it('does not ask a Stripe-paid barn to buy again', () => {
    expect(applePlanAction({ ...base, status: 'active', source: 'stripe', hasStripeCustomer: true })).toBe('status')
    expect(applePlanAction({ ...base, status: 'trialing', source: 'stripe', hasStripeCustomer: true })).toBe('status')
    expect(applePlanAction({ ...base, status: 'past_due', source: 'stripe', hasStripeCustomer: true })).toBe('status')
  })

  it('offers manage for an App Store subscription and hides the offer during the free month', () => {
    expect(applePlanAction({ ...base, status: 'active', source: 'app_store' })).toBe('manage')
    expect(applePlanAction({ ...base, status: 'past_due', source: 'app_store' })).toBe('manage')
    expect(applePlanAction({ ...base, status: null, now: BEFORE })).toBe('hidden')
    expect(applePlanAction({ ...base, status: 'active', source: 'stripe', now: BEFORE, hasStripeCustomer: true })).toBe('status')
  })
})

describe('store price and Apple management', () => {
  it('uses the store price in the monthly barn sentence', () => {
    expect(storePriceLine('$9.99')).toBe('$9.99/month for the whole barn')
    expect(storePriceLine('US$9.99')).toBe('US$9.99/month for the whole barn')
    expect(storePriceLine('  ')).toBe('$9.99/month for the whole barn')
    expect(storePriceLine(null)).toBe('$9.99/month for the whole barn')
  })

  it('opens Apple subscription settings when RevenueCat has no link', () => {
    expect(managementUrl(null)).toBe('https://apps.apple.com/account/subscriptions')
    expect(managementUrl('https://apps.apple.com/account/subscriptions?id=1')).toContain('apps.apple.com')
    expect(managementUrl('itms-apps://apps.apple.com/account/subscriptions')).toBe('https://apps.apple.com/account/subscriptions')
  })
})

describe('RevenueCat webhook', () => {
  it('accepts the secret as the header or as a Bearer token', () => {
    expect(revenueCatAuthorized('top-secret', 'top-secret')).toBe(true)
    expect(revenueCatAuthorized('Bearer top-secret', 'top-secret')).toBe(true)
    expect(revenueCatAuthorized('Bearer wrong', 'top-secret')).toBe(false)
    expect(revenueCatAuthorized('', 'top-secret')).toBe(false)
    expect(revenueCatAuthorized('top-secret', '')).toBe(false)
  })

  it('keeps Stripe events out and records an App Store purchase for the barn', () => {
    expect(storeFromRevenueCat('STRIPE')).toBeNull()
    expect(storeFromRevenueCat('APP_STORE')).toBe('app_store')
    expect(decideRevenueCatEvent(event({ store: 'STRIPE' }))).toEqual({ kind: 'ignore' })
    const decision = decideRevenueCatEvent(event())
    expect(decision.kind).toBe('write')
    if (decision.kind !== 'write') return
    expect(decision.write.barnId).toBe(BARN)
    expect(decision.write.status).toBe('active')
    expect(decision.write.source).toBe('app_store')
    expect(decision.write.cancelAtPeriodEnd).toBe(false)
    expect(decision.write.productId).toBe(APPLE_MONTHLY_PRODUCT)
    expect(storeBillingUpsert(decision.write, '2026-12-16T00:00:00.000Z')).toMatchObject({
      barn_id: BARN,
      billing_source: 'app_store',
      status: 'active',
      store_product_id: APPLE_MONTHLY_PRODUCT,
    })
  })

  it('maps cancel, expire, and billing problems without dropping access early', () => {
    const cancel = decideRevenueCatEvent(event({ type: 'CANCELLATION', cancel_reason: 'UNSUBSCRIBE' }))
    expect(cancel.kind === 'write' && cancel.write.status).toBe('active')
    expect(cancel.kind === 'write' && cancel.write.cancelAtPeriodEnd).toBe(true)
    const expired = decideRevenueCatEvent(event({ type: 'EXPIRATION' }))
    expect(expired.kind === 'write' && expired.write.status).toBe('canceled')
    const issue = decideRevenueCatEvent(event({ type: 'BILLING_ISSUE' }))
    expect(issue.kind === 'write' && issue.write.status).toBe('past_due')
  })

  it('is idempotent and will not turn off a live Stripe barn', () => {
    expect(decideRevenueCatEvent(event(), new Set(['evt_1']))).toEqual({ kind: 'duplicate' })
    expect(decideRevenueCatEvent(event({ app_user_id: 'not-a-barn' }))).toEqual({ kind: 'ignore' })
    expect(decideRevenueCatEvent(event({ type: 'TEST' }))).toEqual({ kind: 'ignore' })
    expect(storeEventWouldClobberStripe({ source: 'stripe', status: 'active' })).toBe(true)
    expect(storeEventWouldClobberStripe({ source: 'stripe', status: 'trialing' })).toBe(true)
    expect(storeEventWouldClobberStripe({ source: 'app_store', status: 'active' })).toBe(false)
    expect(storeEventWouldClobberStripe(null)).toBe(false)
  })

  it('accepts the Test Store monthly product and the barn entitlement', () => {
    const testStore = decideRevenueCatEvent(
      event({ store: 'TEST_STORE', product_id: 'monthly', entitlement_ids: [BARN_ENTITLEMENT] }),
    )
    expect(testStore.kind).toBe('write')
    expect(MONTHLY_PACKAGE_ID).toBe('$rc_monthly')
  })

  it('keeps the purchase screen and the webhook on the store path', () => {
    const screen = readFileSync(new URL('../ui/ApplePlan.tsx', import.meta.url), 'utf8')
    expect(screen).toContain('Restore Purchases')
    expect(screen).toContain('Manage or Cancel subscription')
    expect(screen).toContain('<BackButton')
    expect(screen).toContain('Terms of Service')
    expect(screen).toContain('Privacy Policy')
    expect(screen).toContain('Unlimited animals and helpers')
    expect(screen).not.toContain('openCheckout')
    expect(screen).not.toContain('family')
    const webhook = readFileSync(new URL('../../supabase/functions/revenuecat-webhook/index.ts', import.meta.url), 'utf8')
    expect(webhook).toContain('revenueCatAuthorized')
    expect(webhook).toContain('REVENUECAT_WEBHOOK_SECRET')
    expect(webhook).toContain('storeEventWouldClobberStripe')
    const sql = readFileSync(new URL('../../supabase/migrations/20261216120000_app_store_billing.sql', import.meta.url), 'utf8')
    expect(sql).toContain('billing_source')
    expect(sql).toContain('revenuecat_events')
    expect(sql).toContain('service_role')
  })

  it('notices when the billing source column has not been added yet', () => {
    expect(billingSourceColumnMissing({ code: '42703', message: 'column billing_source does not exist' })).toBe(true)
    expect(billingSourceColumnMissing({ code: 'PGRST204', message: 'billing_source' })).toBe(true)
    expect(billingSourceColumnMissing({ message: 'permission denied' })).toBe(false)
    expect(billingSourceColumnMissing(null)).toBe(false)
  })
})
