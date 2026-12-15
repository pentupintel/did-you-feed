// Signed-in owner with no email. Makes a new recovery code and turns the old one off.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { isDeliverableEmail } from '../../../src/domain/ownerAccount.ts'
import { json, preflight } from '../_shared/owner.ts'
import { issueRecoveryCode } from '../_shared/recoveryCode.ts'

Deno.serve(async (req) => {
  const early = preflight(req)
  if (early) return early
  if (req.method !== 'POST') return json(req, 405, { error: 'POST only.' })

  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!url || !serviceKey || !token) return json(req, 401, { error: 'Sign in first.' })

  const admin = createClient(url, serviceKey)
  const { data, error } = await admin.auth.getUser(token)
  const userId = data.user?.id
  if (error || !userId) return json(req, 401, { error: 'Sign in first.' })

  const { data: login, error: loginError } = await admin.from('owner_logins').select('email').eq('user_id', userId).maybeSingle()
  if (loginError || !login) return json(req, 400, { error: 'This account resets by email.' })
  if (login.email && isDeliverableEmail(String(login.email))) {
    return json(req, 400, { error: 'This account resets by email.' })
  }

  try {
    const code = await issueRecoveryCode(admin, userId)
    return json(req, 200, { ok: true, code })
  } catch {
    return json(req, 500, { error: 'Could not make a recovery code.' })
  }
})
