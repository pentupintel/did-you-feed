import { isStripeSecretKey } from '../../../src/domain/billing.ts'
import { stripeStopAction, type StripeStop } from '../../../src/domain/accountDeletion.ts'

/** Stripe REST calls. The secret key stays in the function environment. */

export async function stripeForm(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  fields: Array<[string, string]>,
): Promise<Record<string, unknown>> {
  const key = Deno.env.get('STRIPE_SECRET_KEY') ?? ''
  if (!isStripeSecretKey(key)) throw new Error('Stripe is not configured.')
  const params = new URLSearchParams()
  for (const [name, value] of fields) params.append(name, value)
  const query = method === 'GET' && fields.length > 0 ? `?${params.toString()}` : ''
  const response = await fetch(`https://api.stripe.com${path}${query}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: method === 'POST' ? params.toString() : undefined,
  })
  const json = (await response.json()) as { error?: { message?: string } }
  if (!response.ok) {
    const message = json.error?.message || 'Stripe could not complete that.'
    console.error('Stripe request failed', { method, path, status: response.status, message })
    throw new Error(message)
  }
  return json as Record<string, unknown>
}

/** Stop a subscription from charging again. Throws when Stripe cannot be reached, so the caller can stop and change nothing. */
export async function stripeStopRenewal(subscriptionId: string): Promise<StripeStop> {
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) throw new Error('Bad subscription id.')
  const path = `/v1/subscriptions/${subscriptionId}`
  let current: Record<string, unknown>
  try {
    current = await stripeForm('GET', path, [])
  } catch (caught) {
    if (caught instanceof Error && /no such subscription/i.test(caught.message)) return 'none'
    throw caught
  }
  const action = stripeStopAction(typeof current.status === 'string' ? current.status : null, current.cancel_at_period_end === true)
  if (action === 'end-at-period-end') await stripeForm('POST', path, [['cancel_at_period_end', 'true']])
  if (action === 'cancel-now') await stripeForm('DELETE', path, [])
  return action
}
