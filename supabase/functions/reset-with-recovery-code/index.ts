// Forgot password for a username with no email. No login required.
// Unknown usernames and wrong codes return the same error. Codes are not logged.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { isDeliverableEmail, normalizeOwnerUsername } from '../../../src/domain/ownerAccount.ts'
import {
  RECOVERY_GENERIC_ERROR,
  RECOVERY_LOCKOUT_ERROR,
  normalizeRecoveryCode,
} from '../../../src/domain/recoveryCode.ts'
import { json, preflight } from '../_shared/owner.ts'
import {
  clientIp,
  issueRecoveryCode,
  priorRecoveryAttempts,
  recordRecoveryAttempt,
  recoveryCodeMatches,
} from '../_shared/recoveryCode.ts'

Deno.serve(async (req) => {
  const early = preflight(req)
  if (early) return early
  if (req.method !== 'POST') return json(req, 405, { error: 'POST only.' })

  let body: { username?: unknown; code?: unknown; password?: unknown }
  try {
    body = await req.json()
  } catch {
    return json(req, 400, { error: RECOVERY_GENERIC_ERROR })
  }
  const password = typeof body.password === 'string' ? body.password : ''
  if (password.length < 8 || password.length > 72) return json(req, 400, { error: 'Use at least 8 characters.' })

  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase().slice(0, 64) : ''
  const code = typeof body.code === 'string' ? body.code : ''
  if (!username) return json(req, 400, { error: RECOVERY_GENERIC_ERROR })

  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!url || !serviceKey) return json(req, 500, { error: 'Could not reset the password. Try again.' })
  const admin = createClient(url, serviceKey)
  const ip = clientIp(req)

  try {
    const status = await priorRecoveryAttempts(admin, username, ip)
    if (status === 'locked') return json(req, 429, { error: RECOVERY_LOCKOUT_ERROR })
    await recordRecoveryAttempt(admin, username, ip)
  } catch {
    return json(req, 500, { error: 'Could not reset the password. Try again.' })
  }

  const canonical = normalizeRecoveryCode(code)
  const cleanName = normalizeOwnerUsername(username)
  if (!canonical || !cleanName) return json(req, 400, { error: RECOVERY_GENERIC_ERROR })

  const { data: login, error: loginError } = await admin
    .from('owner_logins')
    .select('user_id, email')
    .eq('username', cleanName)
    .maybeSingle()
  if (loginError) return json(req, 500, { error: 'Could not reset the password. Try again.' })

  const userId = login && !(login.email && isDeliverableEmail(String(login.email))) ? String(login.user_id) : ''
  const { data: saved, error: savedError } = userId
    ? await admin.from('recovery_codes').select('code_hash').eq('user_id', userId).maybeSingle()
    : { data: null, error: null }
  if (savedError) return json(req, 500, { error: 'Could not reset the password. Try again.' })

  const match = await recoveryCodeMatches(canonical, saved?.code_hash ? String(saved.code_hash) : null)
  if (!userId || !match) return json(req, 400, { error: RECOVERY_GENERIC_ERROR })

  const updated = await admin.auth.admin.updateUserById(userId, { password })
  if (updated.error) return json(req, 500, { error: 'Could not reset the password. Try again.' })

  try {
    const next = await issueRecoveryCode(admin, userId)
    return json(req, 200, { ok: true, code: next })
  } catch {
    return json(req, 500, { error: 'The password was changed. Sign in, then make a new recovery code from Profile.' })
  }
})
