// Stripe calls this. JWT is off. The signature is the check.
// Applying the same event twice writes the same barn row.
import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  absorbSubscription,
  billingUpsertPayload,
  mapStripeEvent,
  missingBarnMessage,
  resolveWebhookBarnId,
  stripeSignatureValid,
} from '../../../src/domain/billing.ts'
import { stripeForm } from '../_shared/stripeApi.ts'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return Response.json({ received: false }, { status: 405 })
  const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? ''
  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!secret || !url || !serviceKey) return Response.json({ received: false }, { status: 500 })

  const payload = await req.text()
  const header = req.headers.get('Stripe-Signature') ?? ''
  const valid = await stripeSignatureValid(payload, header, secret, Math.floor(Date.now() / 1000))
  if (!valid) return Response.json({ received: false }, { status: 400 })

  let event: { id?: string; type?: string; data?: { object?: Record<string, unknown> } }
  try {
    event = JSON.parse(payload) as typeof event
  } catch {
    return Response.json({ received: false }, { status: 400 })
  }
  let patch = mapStripeEvent(event)
  if (!patch) return Response.json({ received: true })
  if (patch.subscriptionId && !patch.status) {
    try {
      const subscription = await stripeForm('GET', `/v1/subscriptions/${patch.subscriptionId}`, [])
      patch = absorbSubscription(patch, subscription)
    } catch {
      console.error(
        `stripe-webhook: could not read subscription ${patch.subscriptionId} for event ${event.id ?? 'unknown'} (${event.type ?? 'unknown'})`,
      )
    }
  }

  const admin = createClient(url, serviceKey)
  let customerBarnId: string | null = null
  if (!patch.barnId && patch.customerId) {
    const { data, error } = await admin
      .from('barn_billing')
      .select('barn_id')
      .eq('stripe_customer_id', patch.customerId)
      .maybeSingle()
    if (error) return Response.json({ received: false }, { status: 500 })
    customerBarnId = typeof data?.barn_id === 'string' ? data.barn_id : null
  }
  let subscriptionBarnId: string | null = null
  if (!patch.barnId && !customerBarnId && patch.subscriptionId) {
    const { data, error } = await admin
      .from('barn_billing')
      .select('barn_id')
      .eq('stripe_subscription_id', patch.subscriptionId)
      .maybeSingle()
    if (error) return Response.json({ received: false }, { status: 500 })
    subscriptionBarnId = typeof data?.barn_id === 'string' ? data.barn_id : null
  }
  const barnId = resolveWebhookBarnId({
    eventBarnId: patch.barnId,
    customerBarnId,
    subscriptionBarnId,
  })
  if (!barnId) {
    console.error(missingBarnMessage(event.id, event.type))
    return Response.json({ received: true })
  }

  const upsertPayload = billingUpsertPayload({ ...patch, barnId }, new Date().toISOString())
  if (!upsertPayload) return Response.json({ received: true })
  const { error } = await admin.from('barn_billing').upsert(upsertPayload, { onConflict: 'barn_id' })
  if (error) return Response.json({ received: false }, { status: 500 })
  return Response.json({ received: true })
})
