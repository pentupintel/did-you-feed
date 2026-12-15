// New barn owner. No signed-in user yet. The service role confirms the email so
// a username@users.didyoufeed.invalid address never needs a confirmation click.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { json, preflight } from '../_shared/owner.ts'
import { issueRecoveryCode } from '../_shared/recoveryCode.ts'
import { isDeliverableEmail, ownerSignupError, ownerSignupTakenMessage, ownerUsernameEmail, normalizeOwnerUsername } from '../../../src/domain/ownerAccount.ts'

const HOUR = 60 * 60 * 1000

Deno.serve(async (req) => {
  const early = preflight(req)
  if (early) return early
  if (req.method !== 'POST') return json(req, 405, { error: 'POST only.' })

  let body: { username?: unknown; password?: unknown; email?: unknown; name?: unknown }
  try {
    body = await req.json()
  } catch {
    return json(req, 400, { error: 'Missing the account.' })
  }
  const username = typeof body.username === 'string' ? body.username : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const email = typeof body.email === 'string' ? body.email.trim() : ''
  const displayName = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : ''
  const problem = ownerSignupError({ username, password, email })
  if (problem) return json(req, 400, { error: problem })
  const clean = normalizeOwnerUsername(username)
  if (!clean) return json(req, 400, { error: 'Use 3 to 30 letters, numbers, dots, or dashes.' })

  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!url || !serviceKey) return json(req, 500, { error: "Sign-in isn't available right now." })
  const admin = createClient(url, serviceKey)

  const since = new Date(Date.now() - HOUR).toISOString()
  const { count, error: countError } = await admin
    .from('owner_logins')
    .select('user_id', { count: 'exact', head: true })
    .gte('created_at', since)
  if (countError) return json(req, 500, { error: 'Could not create the account.' })
  if ((count ?? 0) >= 30) return json(req, 429, { error: 'Too many new accounts this hour. Try again later.' })

  const mailbox = email && isDeliverableEmail(email) ? email.trim().toLowerCase() : ownerUsernameEmail(clean)
  const created = await admin.auth.admin.createUser({
    email: mailbox,
    password,
    email_confirm: true,
    user_metadata: { username: clean, ...(displayName ? { name: displayName } : {}) },
  })
  const userId = created.data.user?.id
  if (created.error || !userId) {
    const taken = /already|registered|exists/i.test(created.error?.message ?? '')
    const usedEmail = Boolean(email && isDeliverableEmail(email))
    return json(req, taken ? 409 : 500, {
      error: taken ? ownerSignupTakenMessage(usedEmail) : 'Could not create the account.',
    })
  }
  const saved = await admin.from('owner_logins').insert({
    user_id: userId,
    username: clean,
    email: email && isDeliverableEmail(email) ? email.trim().toLowerCase() : null,
  })
  if (saved.error) {
    await admin.auth.admin.deleteUser(userId)
    return json(req, saved.error.code === '23505' ? 409 : 500, {
      error: saved.error.code === '23505' ? ownerSignupTakenMessage(false) : 'Could not create the account.',
    })
  }
  if (email && isDeliverableEmail(email)) return json(req, 200, { ok: true, email: mailbox })
  try {
    const recoveryCode = await issueRecoveryCode(admin, userId)
    return json(req, 200, { ok: true, email: mailbox, recoveryCode })
  } catch {
    await admin.from('owner_logins').delete().eq('user_id', userId)
    await admin.auth.admin.deleteUser(userId)
    return json(req, 500, { error: 'Could not create the account.' })
  }
})
