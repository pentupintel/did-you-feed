// RevenueCat calls this. JWT is off. The Authorization header is the check.
// The same event id is stored once and does not write the barn again.
// Stripe store events are ignored. Deploy this only with the app-store billing migration.
import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  decideRevenueCatEvent,
  revenueCatAuthorized,
  storeBillingUpsert,
  storeEventWouldClobberStripe,
} from '../../../src/domain/storeBilling.ts'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return Response.json({ received: false }, { status: 405 })
  const secret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET') ?? ''
  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!secret || !url || !serviceKey) return Response.json({ received: false }, { status: 500 })
  if (!revenueCatAuthorized(req.headers.get('Authorization'), secret)) {
    return Response.json({ received: false }, { status: 401 })
  }

  let body: unknown
  try {
    body = JSON.parse(await req.text())
  } catch {
    return Response.json({ received: false }, { status: 400 })
  }

  const admin = createClient(url, serviceKey)
  const decision = decideRevenueCatEvent(body)
  if (decision.kind === 'ignore') return Response.json({ received: true })

  const eventId = decision.kind === 'write' ? decision.write.eventId : null
  if (decision.kind === 'duplicate') return Response.json({ received: true })
  if (!eventId || decision.kind !== 'write') return Response.json({ received: true })

  const seen = await admin.from('revenuecat_events').select('event_id').eq('event_id', eventId).maybeSingle()
  if (seen.error) return Response.json({ received: false }, { status: 500 })
  if (seen.data) return Response.json({ received: true })

  const current = await admin
    .from('barn_billing')
    .select('billing_source, status')
    .eq('barn_id', decision.write.barnId)
    .maybeSingle()
  if (current.error) return Response.json({ received: false }, { status: 500 })
  const row = current.data
  if (
    storeEventWouldClobberStripe(
      row
        ? {
            source: typeof row.billing_source === 'string' ? row.billing_source : null,
            status: typeof row.status === 'string' ? row.status : null,
          }
        : null,
    )
  ) {
    const skipped = await admin.from('revenuecat_events').insert({
      event_id: eventId,
      barn_id: decision.write.barnId,
      event_type: decision.write.eventType,
      store: decision.write.source,
    })
    if (skipped.error && skipped.error.code !== '23505') return Response.json({ received: false }, { status: 500 })
    return Response.json({ received: true, skipped: 'stripe' })
  }

  const { error } = await admin
    .from('barn_billing')
    .upsert(storeBillingUpsert(decision.write, new Date().toISOString()), { onConflict: 'barn_id' })
  if (error) return Response.json({ received: false }, { status: 500 })
  const saved = await admin.from('revenuecat_events').insert({
    event_id: eventId,
    barn_id: decision.write.barnId,
    event_type: decision.write.eventType,
    store: decision.write.source,
  })
  if (saved.error && saved.error.code !== '23505') return Response.json({ received: false }, { status: 500 })
  return Response.json({ received: true })
})
