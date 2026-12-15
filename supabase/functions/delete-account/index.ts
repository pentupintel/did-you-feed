// Delete the signed-in person's account. Build 128. NOT DEPLOYED.
//
// Order matters, and every step can be run again safely:
//   1. Work out which barns this person owns (from the login, never from the request body).
//   2. Stop any Stripe subscription from charging again. If Stripe fails, STOP: nothing else has changed.
//   3. delete_account_data(): soft-deletes the barn and memberships, removes login side data. Never deletes barn rows.
//   4. Turn off helper logins that only belonged to a closed barn.
//   5. End this person's sessions, then ban and scrub their Auth login. The Auth user is never deleted:
//      barns, members and more are ON DELETE CASCADE from auth.users.
import { json, preflight, requireSignedIn } from '../_shared/owner.ts'
import { stripeStopRenewal } from '../_shared/stripeApi.ts'
import { DELETE_WORD, STRIPE_FAILED_MESSAGE, deleteWordOk } from '../../../src/domain/accountDeletion.ts'

const BAN = '876000h'

function randomPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(36))
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text)
}

Deno.serve(async (req) => {
  const early = preflight(req)
  if (early) return early
  if (req.method !== 'POST') return json(req, 405, { error: 'POST only.' })

  let body: { confirm?: unknown }
  try {
    body = await req.json()
  } catch {
    return json(req, 400, { error: 'Type ' + DELETE_WORD + ' to confirm.' })
  }
  if (typeof body.confirm !== 'string' || !deleteWordOk(body.confirm)) {
    return json(req, 400, { error: 'Type ' + DELETE_WORD + ' to confirm.' })
  }

  const caller = await requireSignedIn(req)
  if (!caller.ok) return caller.response
  const { admin, userId, token } = caller

  try {
    // 1. Barns this login owns and has not already closed.
    const [byOwner, byMember] = await Promise.all([
      admin.from('barns').select('id').eq('owner_id', userId).is('deleted_at', null),
      admin.from('members').select('barn_id').eq('user_id', userId).eq('role', 'owner').is('removed_at', null),
    ])
    if (byOwner.error || byMember.error) return json(req, 500, { error: 'Could not delete the account. Nothing was changed. Try again.' })
    const owned = [
      ...new Set([
        ...((byOwner.data ?? []) as { id: string }[]).map((row) => row.id),
        ...((byMember.data ?? []) as { barn_id: string }[]).map((row) => row.barn_id),
      ]),
    ]

    // 2. Stripe first. Fail closed: a barn that is deleted but still billed is the one outcome we must avoid.
    const stripe: string[] = []
    if (owned.length > 0) {
      const billing = await admin.from('barn_billing').select('barn_id, stripe_subscription_id, status').in('barn_id', owned)
      if (billing.error) return json(req, 500, { error: 'Could not delete the account. Nothing was changed. Try again.' })
      for (const row of (billing.data ?? []) as { stripe_subscription_id?: string | null; status?: string | null }[]) {
        const id = typeof row.stripe_subscription_id === 'string' ? row.stripe_subscription_id : ''
        if (!id || row.status === 'canceled' || row.status === 'incomplete_expired') continue
        try {
          stripe.push(await stripeStopRenewal(id))
        } catch (caught) {
          console.error('delete-account: stripe stop failed', { userId, message: caught instanceof Error ? caught.message : 'unknown' })
          return json(req, 502, { error: STRIPE_FAILED_MESSAGE })
        }
      }
    }

    // 3. Database: soft deletes and login side data.
    const done = await admin.rpc('delete_account_data', { p_user: userId })
    if (done.error) {
      const code = String(done.error.code ?? '')
      console.error('delete-account: rpc failed', { userId, code })
      // The migration has not been applied yet.
      if (code === 'PGRST202' || code === '42883') return json(req, 503, { error: 'not_ready' })
      return json(req, 500, { error: 'Could not delete the account. Try again.' })
    }
    const result = (done.data ?? {}) as { helperUserIds?: unknown }
    const helperIds = Array.isArray(result.helperUserIds) ? result.helperUserIds.filter((id): id is string => typeof id === 'string') : []

    // 4. Helper and sitter logins of a closed barn are banned, the same way "remove helper login" does it.
    for (const id of helperIds) {
      const banned = await admin.auth.admin.updateUserById(id, { ban_duration: BAN })
      if (banned.error) console.error('delete-account: could not ban a helper login', { userId, helper: id })
    }

    // 5. This person's own login: end sessions, then ban and scrub. Never deleteUser.
    try {
      await admin.auth.admin.signOut(token, 'global')
    } catch {
      /* The ban below also stops refreshing. */
    }
    const scrubbed = await admin.auth.admin.updateUserById(userId, {
      email: 'deleted-' + userId + '@deleted.didyoufeed.invalid',
      email_confirm: true,
      password: randomPassword(),
      ban_duration: BAN,
      user_metadata: { username: null, name: null, deleted: true },
    })
    if (scrubbed.error) {
      console.error('delete-account: login scrub failed', { userId })
      return json(req, 500, { error: 'Your barn access was removed, but we could not finish closing your login. Try again.' })
    }
    await admin.from('account_deletions').update({ auth_scrubbed_at: new Date().toISOString(), stripe_action: stripe.join(',') || null }).eq('user_id', userId)
    return json(req, 200, { ok: true })
  } catch (caught) {
    console.error('delete-account failed', { userId, message: caught instanceof Error ? caught.message : 'unknown' })
    return json(req, 500, { error: 'Could not delete the account. Try again.' })
  }
})
