// Owner starts a subscription Checkout Session. JWT stays on.
// STRIPE_SECRET_KEY, APP_ORIGINS, and the injected service role are environment secrets.
import {
  STRIPE_PRICE_LOOKUP_KEY,
  allowedOrigin,
  checkoutReturnUrls,
  checkoutAlreadyLive,
  coveredSubscriptionStatus,
  stripeCustomerMissing,
  trialEndParam,
} from '../../../src/domain/billing.ts'
import { json, preflight, readBarnId, requireOwner } from '../_shared/owner.ts'
import { stripeForm } from '../_shared/stripeApi.ts'

async function openSubscription(customerId: string): Promise<{ id: string; status: 'trialing' | 'active' } | null> {
  const listed = await stripeForm('GET', '/v1/subscriptions', [
    ['customer', customerId],
    ['status', 'all'],
    ['limit', '20'],
  ])
  const rows = Array.isArray(listed.data) ? listed.data : []
  const statuses = rows.map((row) => (row as { status?: string }).status)
  const status = coveredSubscriptionStatus(statuses)
  if (!status) return null
  const match = rows.find((row) => (row as { status?: string }).status === status) as { id?: string } | undefined
  return match?.id ? { id: match.id, status } : null
}

Deno.serve(async (req) => {
  const early = preflight(req)
  if (early) return early
  if (req.method !== 'POST') return json(req, 405, { error: 'POST only.' })
  let body: { barnId?: unknown; origin?: unknown }
  try {
    body = await req.json()
  } catch {
    return json(req, 400, { error: 'Missing barn.' })
  }
  const barnId = readBarnId(body.barnId)
  const requestedOrigin = typeof body.origin === 'string' ? body.origin : ''
  const origin = allowedOrigin(requestedOrigin, Deno.env.get('APP_ORIGINS') ?? '')
  if (!barnId) return json(req, 400, { error: 'Missing barn.' })
  if (!origin) {
    console.error('create-checkout-session origin refused', { origin: requestedOrigin })
    return json(req, 400, { error: 'That return address is not allowed.' })
  }

  const caller = await requireOwner(req, barnId)
  if (!caller.ok) return caller.response

  const { data: billing, error: billingError } = await caller.admin
    .from('barn_billing')
    .select('stripe_customer_id, status')
    .eq('barn_id', barnId)
    .maybeSingle()
  if (billingError) {
    console.error('create-checkout-session billing read', { barnId, message: billingError.message, code: billingError.code })
    return json(req, 500, { error: 'Could not read billing for this barn.' })
  }
  try {
    const prices = await stripeForm('GET', '/v1/prices', [
      ['lookup_keys[]', STRIPE_PRICE_LOOKUP_KEY],
      ['active', 'true'],
      ['limit', '1'],
    ])
    const priceId = Array.isArray(prices.data) ? (prices.data[0] as { id?: string } | undefined)?.id ?? '' : ''
    if (!priceId) {
      console.error('create-checkout-session missing price', { barnId, lookup: STRIPE_PRICE_LOOKUP_KEY })
      return json(req, 502, { error: 'The monthly price is not set up in Stripe.' })
    }

    let customerId = typeof billing?.stripe_customer_id === 'string' ? billing.stripe_customer_id : ''
    let live: { id: string; status: 'trialing' | 'active' } | null = null
    let customerMissing = false
    if (customerId) {
      try {
        live = await openSubscription(customerId)
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : 'Billing is not available right now.'
        if (!stripeCustomerMissing(message)) throw caught
        console.error('create-checkout-session stale customer', { barnId, message })
        customerMissing = true
        live = null
      }
    }
    if (checkoutAlreadyLive({ liveSubscription: live, customerMissing }) && live) {
      const { error } = await caller.admin.from('barn_billing').upsert(
        {
          barn_id: barnId,
          stripe_customer_id: customerId,
          stripe_subscription_id: live.id,
          status: live.status,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'barn_id' },
      )
      if (error) {
        console.error('create-checkout-session save subscription', { barnId, message: error.message })
        return json(req, 500, { error: 'Could not save the billing customer.' })
      }
      return json(req, 200, { already: true })
    }
    if (customerMissing || !live) customerId = ''
    if (!customerId) {
      const customerFields: Array<[string, string]> = [['metadata[barn_id]', barnId]]
      if (caller.email) customerFields.unshift(['email', caller.email])
      const customer = await stripeForm('POST', '/v1/customers', customerFields)
      customerId = typeof customer.id === 'string' ? customer.id : ''
      if (!customerId) return json(req, 502, { error: 'Stripe did not return a customer.' })
      const { error } = await caller.admin.from('barn_billing').upsert(
        {
          barn_id: barnId,
          stripe_customer_id: customerId,
          stripe_subscription_id: null,
          status: null,
          current_period_end: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'barn_id' },
      )
      if (error) {
        console.error('create-checkout-session save customer', { barnId, message: error.message })
        return json(req, 500, { error: 'Could not save the billing customer.' })
      }
    }

    const urls = checkoutReturnUrls(origin)
    const fields: Array<[string, string]> = [
      ['mode', 'subscription'],
      ['customer', customerId],
      ['client_reference_id', barnId],
      ['line_items[0][price]', priceId],
      ['line_items[0][quantity]', '1'],
      ['payment_method_collection', 'always'],
      ['success_url', urls.successUrl],
      ['cancel_url', urls.cancelUrl],
      ['metadata[barn_id]', barnId],
      ['subscription_data[metadata][barn_id]', barnId],
    ]
    const trialEnd = trialEndParam(new Date())
    if (trialEnd) fields.push(['subscription_data[trial_end]', String(trialEnd)])

    const session = await stripeForm('POST', '/v1/checkout/sessions', fields)
    const url = typeof session.url === 'string' ? session.url : ''
    if (!url) return json(req, 502, { error: 'Stripe did not return a checkout link.' })
    return json(req, 200, { url })
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : 'Billing is not available right now.'
    console.error('create-checkout-session failed', { barnId, message })
    return json(req, 502, { error: message })
  }
})
