// Forgot password for a username (or the email saved on the account). No login required.
//   body: { login: "keegan" | "keegan@home.com" }
//   answer: { status: 'sent' | 'none' | 'unavailable' }  (never the address, never the account)
// 'none' means: no email on file, no such account, or too many tries. The app then says
// "Ask your barn owner to reset it from Access." or offers the recovery code.
// The reset link is made with the admin API and mailed by Resend. Supabase's own mailer is not used,
// so the sign-in address can stay as it is and the 2-emails-an-hour auth limit does not apply.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { isDeliverableEmail, normalizeOwnerUsername } from '../../../src/domain/ownerAccount.ts'
import { json, preflight } from '../_shared/owner.ts'
import { clientIp, priorRecoveryAttempts, recordRecoveryAttempt } from '../_shared/recoveryCode.ts'

const COOLDOWN_MS = 60 * 1000
const APP_URL = 'https://app.didyoufeed.com'

type Admin = ReturnType<typeof createClient>

async function userIdsFor(admin: Admin, login: string): Promise<string[]> {
  if (login.includes('@')) {
    const clean = login.toLowerCase()
    if (!isDeliverableEmail(clean)) return []
    const { data } = await admin.from('login_recovery_emails').select('user_id').eq('email', clean).limit(3)
    return (data ?? []).map((row: { user_id: string }) => row.user_id)
  }
  const name = normalizeOwnerUsername(login)
  if (!name) return []
  const [family, owner] = await Promise.all([
    admin.from('family_logins').select('user_id').ilike('username', name).is('disabled_at', null).limit(1),
    admin.from('owner_logins').select('user_id').ilike('username', name).limit(1),
  ])
  const id = family.data?.[0]?.user_id ?? owner.data?.[0]?.user_id
  return id ? [String(id)] : []
}

async function usernameFor(admin: Admin, userId: string): Promise<string> {
  const [family, owner] = await Promise.all([
    admin.from('family_logins').select('username').eq('user_id', userId).is('disabled_at', null).limit(1),
    admin.from('owner_logins').select('username').eq('user_id', userId).limit(1),
  ])
  return String(family.data?.[0]?.username ?? owner.data?.[0]?.username ?? 'your account')
}

async function sendMail(to: string, username: string, link: string): Promise<boolean> {
  const key = Deno.env.get('RESEND_API_KEY') ?? ''
  const from = Deno.env.get('RESEND_FROM') ?? ''
  if (!key || !from) return false
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to,
      subject: 'Reset your Did You Feed? password',
      text: `Someone asked to reset the password for "${username}" on Did You Feed?.\n\nOpen this link on your phone to pick a new one:\n${link}\n\nIf this was not you, ignore this email. Nothing changes until you open the link.`,
    }),
  })
  return response.ok
}

Deno.serve(async (req) => {
  const early = preflight(req)
  if (early) return early
  if (req.method !== 'POST') return json(req, 405, { error: 'POST only.' })
  const answer = (status: 'sent' | 'none' | 'unavailable') => json(req, 200, { status })

  let body: { login?: unknown }
  try {
    body = await req.json()
  } catch {
    return answer('none')
  }
  const login = typeof body.login === 'string' ? body.login.trim().slice(0, 254) : ''
  if (!login) return answer('none')

  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!url || !serviceKey) return answer('unavailable')
  const admin = createClient(url, serviceKey)

  try {
    const key = `reset:${login.toLowerCase()}`.slice(0, 80)
    if ((await priorRecoveryAttempts(admin, key, clientIp(req))) === 'locked') return answer('none')
    await recordRecoveryAttempt(admin, key, clientIp(req))
  } catch {
    return answer('unavailable')
  }

  let sent = false
  let unavailable = false
  for (const userId of await userIdsFor(admin, login)) {
    const { data: saved } = await admin
      .from('login_recovery_emails')
      .select('email, reset_sent_at')
      .eq('user_id', userId)
      .maybeSingle()
    if (!saved?.email) continue
    if (saved.reset_sent_at && Date.now() - new Date(String(saved.reset_sent_at)).getTime() < COOLDOWN_MS) {
      sent = true
      continue
    }
    const { data: user } = await admin.auth.admin.getUserById(userId)
    const authEmail = user.user?.email
    if (!authEmail) continue
    const made = await admin.auth.admin.generateLink({ type: 'recovery', email: authEmail })
    const hashed = made.data?.properties?.hashed_token
    if (made.error || !hashed) continue
    const link = `${APP_URL}/reset-password?token_hash=${encodeURIComponent(hashed)}&type=recovery`
    const name = await usernameFor(admin, userId)
    if (!(await sendMail(String(saved.email), name, link))) {
      unavailable = true
      continue
    }
    await admin.from('login_recovery_emails').update({ reset_sent_at: new Date().toISOString() }).eq('user_id', userId)
    sent = true
  }
  return answer(sent ? 'sent' : unavailable ? 'unavailable' : 'none')
})
