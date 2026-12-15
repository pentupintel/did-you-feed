// Owner opens the Stripe customer portal. JWT stays on.
import { STRIPE_PORTAL_CONFIGURATION, allowedOrigin, portalFailure } from '../../../src/domain/billing.ts'
import { json, preflight, readBarnId, requireOwner } from '../_shared/owner.ts'
import { stripeForm } from '../_shared/stripeApi.ts'

Deno.serve(async (req) => {
  const early = preflight(req)
  if (early) return early
  if (req.method !== 'POST') return json(req, 405, { error: 'POST only.' })
  let body: { barnId?: unknown; origin?: unknown; flow?: unknown }
  try {
    body = await req.json()
  } catch {
    return json(req, 400, { error: 'Missing barn.' })
  }
  const barnId = readBarnId(body.barnId)
  const origin = allowedOrigin(typeof body.origin === 'string' ? body.origin : '', Deno.env.get('APP_ORIGINS') ?? '')
  if (!barnId) return json(req, 400, { error: 'Missing barn.' })
  if (!origin) return json(req, 400, { error: 'That return address is not allowed.' })

  const caller = await requireOwner(req, barnId)
  if (!caller.ok) return caller.response

  const { data: billing } = await caller.admin
    .from('barn_billing')
    .select('stripe_customer_id, stripe_subscription_id')
    .eq('barn_id', barnId)
    .maybeSingle()
  const customerId = typeof billing?.stripe_customer_id === 'string' ? billing.stripe_customer_id : ''
  const subscriptionId = typeof billing?.stripe_subscription_id === 'string' ? billing.stripe_subscription_id : ''
  if (!customerId) return json(req, 200, { error: 'no_customer' })
  const cancel = body.flow === 'cancel'
  if (cancel && !subscriptionId) return json(req, 200, { error: 'There is no subscription to cancel yet.' })

  try {
    const fields: [string, string][] = [
      ['customer', customerId],
      ['configuration', STRIPE_PORTAL_CONFIGURATION],
      ['return_url', `${origin}/#/profile`],
    ]
    if (cancel) {
      fields.push(['flow_data[type]', 'subscription_cancel'])
      fields.push(['flow_data[subscription_cancel][subscription]', subscriptionId])
    }
    const session = await stripeForm('POST', '/v1/billing_portal/sessions', fields)
    const url = typeof session.url === 'string' ? session.url : ''
    if (!url) return json(req, 502, { error: 'Stripe did not return a billing link.' })
    return json(req, 200, { url })
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : 'Billing is not available right now.'
    const failure = portalFailure(message)
    if (failure.status === 200) console.error('create-portal-session stale customer', { barnId, message })
    else console.error('create-portal-session failed', { barnId, message })
    return json(req, failure.status, { error: failure.error })
  }
})
