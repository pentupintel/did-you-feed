import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  TRIAL_END_UNIX,
  applyBillingPatch,
  allowedOrigin,
  billingAccess,
  pushAlertsOpen,
  CORS_ALLOW_HEADERS,
  CORS_ALLOW_METHODS,
  checkoutReturnUrls,
  checkoutStepTitle,
  corsHeaderMap,
  absorbSubscription,
  billingUpsertPayload,
  coveredSubscriptionStatus,
  mapStripeEvent,
  missingBarnMessage,
  billingFailureText,
  isStripeSecretKey,
  checkoutAlreadyLive,
  portalFailure,
  stripeCustomerMissing,
  needsFreeMonth,
  billingPhaseForBarn,
  billingSeedWhileLoading,
  coveredBillingMemory,
  offerFreeMonth,
  showFreeMonthCard,
  portalNextStep,
  readBillingEnforce,
  resolveWebhookBarnId,
  signStripePayload,
  stripeSignatureValid,
  checkoutReachable,
  trialEndForSignup,
  trialEndParam,
  type BillingWrite,
} from './billing'

const sql = readFileSync(new URL('../../supabase/migrations/20261203020000_barn_billing.sql', import.meta.url), 'utf8')

describe('December trial', () => {
  it('uses Jan 1 2027 00:00 ET for a signup before that instant', () => {
    expect(new Date(TRIAL_END_UNIX * 1000).toISOString()).toBe('2027-01-01T05:00:00.000Z')
    expect(trialEndForSignup(new Date('2026-12-03T12:00:00-05:00'))).toBe(TRIAL_END_UNIX)
    expect(trialEndForSignup(new Date(TRIAL_END_UNIX * 1000 - 1000))).toBe(TRIAL_END_UNIX)
    expect(trialEndParam(new Date('2026-12-03T12:00:00-05:00'))).toBe(TRIAL_END_UNIX)
  })

  it('keeps checkout closed for a trial barn until Jan 1 2027', () => {
    const december = new Date('2026-12-05T12:00:00-05:00')
    const after = new Date('2027-01-02T12:00:00-05:00')
    expect(checkoutReachable(december, null)).toBe(false)
    expect(checkoutReachable(december, 'canceled')).toBe(false)
    expect(checkoutReachable(december, 'active')).toBe(true)
    expect(checkoutReachable(after, null)).toBe(true)
  })

  it('does not offer a trial on or after Jan 1 2027 ET', () => {
    expect(trialEndForSignup(new Date(TRIAL_END_UNIX * 1000))).toBeNull()
    expect(trialEndForSignup(new Date('2027-01-01T00:00:00-05:00'))).toBeNull()
    expect(trialEndParam(new Date('2027-06-01T12:00:00-04:00'))).toBeUndefined()
  })

  it('omits a trial Stripe would reject for being under 48 hours', () => {
    const now = new Date((TRIAL_END_UNIX - 60 * 60) * 1000)
    expect(trialEndForSignup(now)).toBe(TRIAL_END_UNIX)
    expect(trialEndParam(now)).toBeUndefined()
  })
})

describe('billing access', () => {
  it('keeps trialing and active barns fully usable', () => {
    expect(billingAccess({ status: 'trialing', hasRow: true, enforce: true })).toBe('full')
    expect(billingAccess({ status: 'active', hasRow: true, enforce: true })).toBe('full')
  })

  it('makes past_due, unpaid, and canceled barns view-only', () => {
    for (const status of ['past_due', 'unpaid', 'canceled'] as const) {
      expect(billingAccess({ status, hasRow: true, enforce: false })).toBe('view-only')
      expect(billingAccess({ status, hasRow: true, enforce: true })).toBe('view-only')
    }
    expect(billingAccess({ status: 'incomplete', hasRow: true, enforce: false })).toBe('view-only')
  })

  it('leaves a barn with no billing row usable until enforcement is turned on', () => {
    expect(readBillingEnforce(undefined)).toBe(false)
    expect(readBillingEnforce('false')).toBe(false)
    expect(readBillingEnforce('true')).toBe(true)
    expect(billingAccess({ status: null, hasRow: false, enforce: false })).toBe('full')
    expect(billingAccess({ status: null, hasRow: false, enforce: true })).toBe('view-only')
  })

  it('sends alerts for a December barn and skips a canceled one that has expired', () => {
    const december = new Date('2026-12-03T17:00:00.000Z')
    const afterTrial = new Date('2027-01-02T17:00:00.000Z')
    expect(pushAlertsOpen({ deleted: true, enforce: false, hasRow: false, status: null, currentPeriodEnd: null, now: december })).toBe(false)
    expect(pushAlertsOpen({ deleted: false, enforce: false, hasRow: false, status: null, currentPeriodEnd: null, now: december })).toBe(true)
    expect(pushAlertsOpen({ deleted: false, enforce: false, hasRow: true, status: 'trialing', currentPeriodEnd: null, now: december })).toBe(true)
    expect(pushAlertsOpen({ deleted: false, enforce: false, hasRow: true, status: 'active', currentPeriodEnd: null, now: december })).toBe(true)
    expect(pushAlertsOpen({ deleted: false, enforce: false, hasRow: true, status: 'past_due', currentPeriodEnd: null, now: december })).toBe(true)
    expect(
      pushAlertsOpen({
        deleted: false,
        enforce: false,
        hasRow: true,
        status: 'canceled',
        currentPeriodEnd: '2026-12-20T00:00:00.000Z',
        now: december,
      }),
    ).toBe(true)
    expect(
      pushAlertsOpen({
        deleted: false,
        enforce: false,
        hasRow: true,
        status: 'canceled',
        currentPeriodEnd: '2026-12-01T00:00:00.000Z',
        now: december,
      }),
    ).toBe(false)
    expect(pushAlertsOpen({ deleted: false, enforce: false, hasRow: false, status: null, currentPeriodEnd: null, now: afterTrial })).toBe(false)
    expect(pushAlertsOpen({ deleted: false, enforce: true, hasRow: true, status: 'past_due', currentPeriodEnd: null, now: december })).toBe(false)
    expect(pushAlertsOpen({ deleted: false, enforce: true, hasRow: false, status: null, currentPeriodEnd: null, now: december })).toBe(false)
    expect(pushAlertsOpen({ deleted: false, enforce: true, hasRow: true, status: 'trialing', currentPeriodEnd: null, now: december })).toBe(true)
  })

  it('asks for the free month unless the subscription is trialing or active', () => {
    expect(needsFreeMonth(null)).toBe(true)
    expect(needsFreeMonth('canceled')).toBe(true)
    expect(needsFreeMonth('past_due')).toBe(true)
    expect(needsFreeMonth('trialing')).toBe(false)
    expect(needsFreeMonth('active')).toBe(false)
    expect(checkoutStepTitle(null)).toBe('Start your free month')
    expect(checkoutStepTitle('canceled')).toBe('Update billing')
  })

  it('does not offer a free month when the trial was read, or when the read failed', () => {
    const base = {
      loaded: true,
      configured: true,
      barnId: '33aedf72-7404-4ed2-93f6-0a84a034d0dd',
      manages: true,
      readError: false,
      hasRow: true,
      status: 'trialing' as string | null,
    }
    expect(offerFreeMonth(base)).toBe(false)
    expect(offerFreeMonth({ ...base, status: 'active' })).toBe(false)
    expect(offerFreeMonth({ ...base, hasRow: false, status: null })).toBe(true)
    expect(offerFreeMonth({ ...base, readError: true, hasRow: false, status: null })).toBe(false)
    expect(offerFreeMonth({ ...base, loaded: false, hasRow: false, status: null })).toBe(false)
  })

  it('shows no free-month card while billing is still unknown after sign-in', () => {
    const barn = '33aedf72-7404-4ed2-93f6-0a84a034d0dd'
    const phase = billingPhaseForBarn({
      barnId: barn,
      sessionKnown: true,
      record: { barnId: '', phase: 'ready', hasRow: false, status: null },
    })
    expect(phase).toBe('loading')
    expect(
      showFreeMonthCard({
        phase,
        configured: true,
        barnId: barn,
        manages: true,
        hasRow: false,
        status: null,
      }),
    ).toBe(false)
    expect(
      showFreeMonthCard({
        phase: 'unknown',
        configured: true,
        barnId: null,
        manages: true,
        hasRow: false,
        status: null,
      }),
    ).toBe(false)
  })

  it('shows no free-month card when the billing read failed', () => {
    expect(
      showFreeMonthCard({
        phase: 'error',
        configured: true,
        barnId: 'barn-1',
        manages: true,
        hasRow: false,
        status: null,
      }),
    ).toBe(false)
  })

  it('shows the free-month card only after a successful read that is not trialing or active', () => {
    const ready = { phase: 'ready' as const, configured: true, barnId: 'barn-1', manages: true }
    expect(showFreeMonthCard({ ...ready, hasRow: false, status: null })).toBe(true)
    expect(showFreeMonthCard({ ...ready, hasRow: true, status: 'canceled' })).toBe(true)
    expect(showFreeMonthCard({ ...ready, hasRow: true, status: 'trialing' })).toBe(false)
    expect(showFreeMonthCard({ ...ready, hasRow: true, status: 'active' })).toBe(false)
    expect(showFreeMonthCard({ ...ready, phase: 'loading', hasRow: false, status: null })).toBe(false)
    expect(
      coveredBillingMemory({ userId: 'person-1', barnId: 'barn-1', hasRow: true, status: 'trialing' }, 'person-1', 'barn-1'),
    ).toEqual({ hasRow: true, status: 'trialing' })
    expect(coveredBillingMemory({ userId: 'person-1', barnId: 'barn-1', hasRow: false, status: null }, 'person-1', 'barn-1')).toBeNull()
    expect(
      coveredBillingMemory({ userId: 'other', barnId: 'barn-1', hasRow: true, status: 'trialing' }, 'person-1', 'barn-1'),
    ).toBeNull()
  })

  it('keeps the free-month card hidden until a fresh read, unless the barn was already trialing or active', () => {
    expect(billingSeedWhileLoading(null)).toEqual({ loaded: false, hasRow: false, status: null, readError: false })
    expect(billingSeedWhileLoading({ hasRow: false, status: null })).toEqual({
      loaded: false,
      hasRow: false,
      status: null,
      readError: false,
    })
    expect(billingSeedWhileLoading({ hasRow: true, status: 'canceled' })).toEqual({
      loaded: false,
      hasRow: false,
      status: null,
      readError: false,
    })
    expect(billingSeedWhileLoading({ hasRow: true, status: 'trialing' })).toEqual({
      loaded: true,
      hasRow: true,
      status: 'trialing',
      readError: false,
    })
    expect(billingSeedWhileLoading({ hasRow: true, status: 'active' }).loaded).toBe(true)
    const hidden = billingSeedWhileLoading({ hasRow: false, status: null })
    expect(
      offerFreeMonth({
        loaded: hidden.loaded,
        configured: true,
        barnId: 'barn-1',
        manages: true,
        readError: hidden.readError,
        hasRow: hidden.hasRow,
        status: hidden.status,
      }),
    ).toBe(false)
  })
})

describe('checkout errors', () => {
  it('shows the function error and status, and notices a test customer on a live key', () => {
    expect(billingFailureText(502, 'The monthly price is not set up in Stripe.')).toBe(
      'Billing is not available right now (502): The monthly price is not set up in Stripe.',
    )
    expect(billingFailureText(400, 'That return address is not allowed.')).toBe(
      'Billing is not available right now (400): That return address is not allowed.',
    )
    expect(billingFailureText(null, null)).toBe('Billing is not available right now.')
    expect(stripeCustomerMissing("No such customer: 'cus_test'")).toBe(true)
    expect(stripeCustomerMissing('The monthly price is not set up in Stripe.')).toBe(false)
  })

  it('does not treat a stored trial as live when Stripe cannot see that customer or subscription', () => {
    expect(checkoutAlreadyLive({ liveSubscription: { status: 'trialing' }, customerMissing: false })).toBe(true)
    expect(checkoutAlreadyLive({ liveSubscription: { status: 'active' }, customerMissing: false })).toBe(true)
    expect(checkoutAlreadyLive({ liveSubscription: { status: 'trialing' }, customerMissing: true })).toBe(false)
    expect(checkoutAlreadyLive({ liveSubscription: null, customerMissing: true })).toBe(false)
    expect(checkoutAlreadyLive({ liveSubscription: null, customerMissing: false })).toBe(false)
    expect(portalFailure("No such customer: 'cus_VjuO'")).toEqual({ status: 200, error: 'no_customer' })
    expect(portalFailure('Stripe could not complete that.').status).toBe(502)
  })
})

describe('stripe secret keys', () => {
  it('accepts secret and restricted keys and refuses publishable or empty ones', () => {
    expect(isStripeSecretKey('sk_test_abc')).toBe(true)
    expect(isStripeSecretKey('sk_live_abc')).toBe(true)
    expect(isStripeSecretKey('rk_test_abc')).toBe(true)
    expect(isStripeSecretKey('rk_live_abc')).toBe(true)
    expect(isStripeSecretKey('pk_live_abc')).toBe(false)
    expect(isStripeSecretKey('pk_test_abc')).toBe(false)
    expect(isStripeSecretKey('')).toBe(false)
    expect(isStripeSecretKey('sk_')).toBe(false)
  })
})

describe('webhook mapping', () => {
  const session = {
    type: 'checkout.session.completed',
    data: {
      object: {
        client_reference_id: 'barn-1',
        customer: 'cus_1',
        subscription: 'sub_1',
        metadata: { barn_id: 'barn-1' },
      },
    },
  }

  it('maps checkout, subscription, and invoice events onto one barn row', () => {
    expect(mapStripeEvent(session)).toMatchObject({
      barnId: 'barn-1',
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
      status: null,
    })
    expect(
      mapStripeEvent({
        type: 'customer.subscription.updated',
        data: {
          object: {
            id: 'sub_1',
            customer: { id: 'cus_1' },
            status: 'trialing',
            current_period_end: TRIAL_END_UNIX,
            cancel_at_period_end: false,
            metadata: { barn_id: 'barn-1' },
          },
        },
      }),
    ).toMatchObject({
      barnId: 'barn-1',
      status: 'trialing',
      currentPeriodEnd: '2027-01-01T05:00:00.000Z',
      cancelAtPeriodEnd: false,
    })
    expect(
      mapStripeEvent({
        type: 'customer.subscription.deleted',
        data: { object: { id: 'sub_1', customer: 'cus_1', status: 'canceled', metadata: { barn_id: 'barn-1' } } },
      })?.status,
    ).toBe('canceled')
    expect(
      mapStripeEvent({
        type: 'invoice.payment_failed',
        data: { object: { customer: 'cus_1', subscription: 'sub_1', next_payment_attempt: TRIAL_END_UNIX } },
      })?.status,
    ).toBe('past_due')
    expect(
      mapStripeEvent({
        type: 'invoice.payment_failed',
        data: { object: { customer: 'cus_1', subscription: 'sub_1', next_payment_attempt: null } },
      })?.status,
    ).toBe('unpaid')
    expect(
      mapStripeEvent({
        type: 'invoice.paid',
        data: { object: { customer: 'cus_1', subscription: 'sub_1', amount_paid: 999 } },
      })?.status,
    ).toBe('active')
    expect(
      mapStripeEvent({
        type: 'invoice.paid',
        data: { object: { customer: 'cus_1', subscription: 'sub_1', amount_paid: 0 } },
      })?.status,
    ).toBeNull()
    expect(mapStripeEvent({ type: 'charge.succeeded', data: { object: { id: 'ch_1' } } })).toBeNull()
  })

  it('is idempotent when the same event is applied twice', () => {
    const patch = mapStripeEvent(session) as BillingWrite
    const once = applyBillingPatch(null, patch, '2026-12-03T00:00:00.000Z')
    const twice = applyBillingPatch(once, patch, '2026-12-03T00:00:00.000Z')
    expect(twice).toEqual(once)
    const subscribed = mapStripeEvent({
      type: 'customer.subscription.created',
      data: {
        object: {
          id: 'sub_1',
          customer: 'cus_1',
          status: 'active',
          metadata: { barn_id: 'barn-1' },
          items: { data: [{ current_period_end: TRIAL_END_UNIX }] },
        },
      },
    }) as BillingWrite
    const withStatus = applyBillingPatch(once, subscribed, '2026-12-03T00:01:00.000Z')
    const paidAgain = applyBillingPatch(
      withStatus,
      mapStripeEvent({
        type: 'invoice.paid',
        data: { object: { customer: 'cus_1', subscription: 'sub_1', amount_paid: 0, metadata: { barn_id: 'barn-1' } } },
      }) as BillingWrite,
      '2026-12-03T00:02:00.000Z',
    )
    expect(paidAgain?.status).toBe('active')
    expect(paidAgain?.customerId).toBe('cus_1')
  })

  it('accepts the app origin only from the allowlist', () => {
    const list = 'https://barn.example,http://127.0.0.1:43123'
    expect(allowedOrigin('https://barn.example', list)).toBe('https://barn.example')
    expect(allowedOrigin('https://barn.example/', list)).toBe('https://barn.example')
    expect(allowedOrigin('https://evil.example', list)).toBeNull()
    expect(allowedOrigin('https://barn.example/today', list)).toBeNull()
    expect(allowedOrigin('https://app.didyoufeed.com', '')).toBe('https://app.didyoufeed.com')
    expect(allowedOrigin('https://app.didyoufeed.com/', 'https://old.example')).toBe('https://app.didyoufeed.com')
    expect(checkoutReturnUrls('https://barn.example')).toEqual({
      successUrl: 'https://barn.example/#/today',
      cancelUrl: 'https://barn.example/#/profile',
    })
  })

  it('sends CORS for an allowlisted origin and leaves other origins unreflected', () => {
    const list = 'https://did-you-feed-one.vercel.app,http://127.0.0.1:43123'
    const allowed = corsHeaderMap('https://did-you-feed-one.vercel.app', list)
    expect(allowed['Access-Control-Allow-Origin']).toBe('https://did-you-feed-one.vercel.app')
    expect(allowed['Access-Control-Allow-Headers']).toBe(CORS_ALLOW_HEADERS)
    expect(CORS_ALLOW_HEADERS).toBe('authorization, x-client-info, apikey, content-type')
    expect(allowed['Access-Control-Allow-Methods']).toBe(CORS_ALLOW_METHODS)
    expect(CORS_ALLOW_METHODS).toBe('POST, OPTIONS')
    expect(corsHeaderMap('https://evil.example', list)['Access-Control-Allow-Origin']).toBeUndefined()
    expect(corsHeaderMap(null, list)['Access-Control-Allow-Headers']).toBe(CORS_ALLOW_HEADERS)
  })

  it('turns a portal response with no customer into the free-month step', () => {
    expect(portalNextStep({ error: 'no_customer' })).toBe('free-month')
    expect(checkoutStepTitle(null)).toBe('Start your free month')
    expect(portalNextStep({ url: 'https://billing.stripe.com/p/session/test' })).toBe('open')
    expect(portalNextStep({ error: 'Only the barn owner can do that.' })).toBe('unavailable')
    expect(portalNextStep(null)).toBe('unavailable')
  })

  it('keeps a trial when checkout is saved as well as the subscription', () => {
    const trial = mapStripeEvent({
      type: 'customer.subscription.created',
      data: {
        object: {
          id: 'sub_1UiPmQIvj0iKgrt5T8K2pJgC',
          customer: 'cus_1',
          status: 'trialing',
          trial_end: TRIAL_END_UNIX,
          metadata: { barn_id: '33aedf72-7404-4ed2-93f6-0a84a034d0dd' },
        },
      },
    })
    expect(trial?.status).toBe('trialing')
    expect(needsFreeMonth('trialing')).toBe(false)
    const checkout = mapStripeEvent({
      type: 'checkout.session.completed',
      data: {
        object: {
          client_reference_id: '33aedf72-7404-4ed2-93f6-0a84a034d0dd',
          customer: 'cus_1',
          subscription: 'sub_1UiPmQIvj0iKgrt5T8K2pJgC',
          metadata: { barn_id: '33aedf72-7404-4ed2-93f6-0a84a034d0dd' },
        },
      },
    })
    const checkoutWrite = billingUpsertPayload(checkout!, '2026-12-03T03:21:00.000Z')
    expect(checkoutWrite).not.toHaveProperty('status')
    const withTrial = absorbSubscription(checkout!, {
      id: 'sub_1UiPmQIvj0iKgrt5T8K2pJgC',
      customer: 'cus_1',
      status: 'trialing',
      current_period_end: TRIAL_END_UNIX,
      metadata: { barn_id: '33aedf72-7404-4ed2-93f6-0a84a034d0dd' },
    })
    expect(billingUpsertPayload(withTrial, '2026-12-03T03:21:00.000Z')?.status).toBe('trialing')
    const paid = mapStripeEvent({
      type: 'invoice.paid',
      data: { object: { customer: 'cus_1', subscription: 'sub_1UiPmQIvj0iKgrt5T8K2pJgC', amount_paid: 0 } },
    })
    expect(
      applyBillingPatch(
        {
          barnId: trial!.barnId!,
          customerId: trial!.customerId,
          subscriptionId: trial!.subscriptionId,
          status: 'trialing',
          currentPeriodEnd: trial!.currentPeriodEnd,
          cancelAtPeriodEnd: false,
          updatedAt: '2026-12-03T03:20:00.000Z',
        },
        paid!,
        '2026-12-03T03:22:00.000Z',
      )?.status,
    ).toBe('trialing')
    expect(coveredSubscriptionStatus(['incomplete', 'trialing'])).toBe('trialing')
    expect(coveredSubscriptionStatus(['canceled'])).toBeNull()
  })

  it('resolves a webhook barn from the customer row before giving up', () => {
    expect(
      resolveWebhookBarnId({ eventBarnId: null, customerBarnId: 'barn-from-customer', subscriptionBarnId: null }),
    ).toBe('barn-from-customer')
    expect(
      resolveWebhookBarnId({ eventBarnId: 'barn-from-event', customerBarnId: 'barn-from-customer', subscriptionBarnId: 'barn-from-sub' }),
    ).toBe('barn-from-event')
    expect(resolveWebhookBarnId({ eventBarnId: null, customerBarnId: null, subscriptionBarnId: 'barn-from-sub' })).toBe(
      'barn-from-sub',
    )
    expect(resolveWebhookBarnId({ eventBarnId: null, customerBarnId: null, subscriptionBarnId: null })).toBeNull()
    expect(missingBarnMessage('evt_123', 'invoice.paid')).toBe('stripe-webhook: no barn for event evt_123 (invoice.paid)')
  })

  it('checks the Stripe signature against the raw body', async () => {
    const body = '{"id":"evt_1"}'
    const header = await signStripePayload(body, 'whsec_test', 1_700_000_000)
    expect(await stripeSignatureValid(body, header, 'whsec_test', 1_700_000_100)).toBe(true)
    expect(await stripeSignatureValid(`${body} `, header, 'whsec_test', 1_700_000_100)).toBe(false)
    expect(await stripeSignatureValid(body, header, 'whsec_test', 1_700_000_000 + 301)).toBe(false)
  })
})

describe('barn_billing migration', () => {
  it('lets members read their barn and lets only the service role write', () => {
    const text = sql.toLowerCase()
    expect(text).toContain('create table if not exists public.barn_billing')
    for (const column of [
      'stripe_customer_id',
      'stripe_subscription_id',
      'status',
      'current_period_end',
      'cancel_at_period_end',
      'updated_at',
    ]) {
      expect(text).toContain(column)
    }
    for (const status of ['trialing', 'active', 'past_due', 'canceled', 'unpaid', 'incomplete']) {
      expect(text).toContain(`'${status}'`)
    }
    expect(text).toContain('for select to authenticated')
    expect(text).toContain('using (public.is_member(barn_id))')
    expect(text).toContain('grant select on table public.barn_billing to authenticated')
    expect(text).toContain('revoke delete on table public.barn_billing from authenticated')
    expect(text).toContain('grant select, insert, update, delete on table public.barn_billing to service_role')
    expect(text).not.toContain('for insert')
    expect(text).not.toContain('for update')
    expect(text).not.toContain('for delete')
    expect(text).not.toContain('to anon')
  })

  it('lets the barn owner read billing when the members row is missing', () => {
    const ownerRead = readFileSync(
      new URL('../../supabase/migrations/20261203040000_barn_billing_owner_read.sql', import.meta.url),
      'utf8',
    ).toLowerCase()
    expect(ownerRead).toContain('public.is_member(barn_id)')
    expect(ownerRead).toContain('b.owner_id = auth.uid()')
    expect(ownerRead).toContain('revoke delete on table public.barn_billing from authenticated')
    expect(ownerRead).not.toContain('for insert')
    expect(ownerRead).not.toContain('for update')
    expect(ownerRead).not.toContain('for delete')
  })
})
