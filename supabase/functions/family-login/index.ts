// The barn owner creates a family login. The service role stays on the server.
import { json, preflight, readBarnId, requireOwner } from '../_shared/owner.ts'
import { familyLoginEmail, familyLoginError, normalizeFamilyLogin, pickSuggestion, usernameCandidates, usernameTakenMessage } from '../../../src/domain/familyLogin.ts'
import { endOfBarnDay } from '../../../src/domain/sitterLogin.ts'

const HOUR = 60 * 60 * 1000
const BAN = '876000h'

Deno.serve(async (req) => {
  const early = preflight(req)
  if (early) return early
  if (req.method !== 'POST') return json(req, 405, { error: 'POST only.' })

  let body: { action?: unknown; barnId?: unknown; name?: unknown; login?: unknown; password?: unknown; id?: unknown; kind?: unknown; endsOn?: unknown }
  try {
    body = await req.json()
  } catch {
    return json(req, 400, { error: 'Missing the helper login.' })
  }
  const barnId = readBarnId(body.barnId)
  if (!barnId) return json(req, 400, { error: 'Missing the barn.' })
  const owner = await requireOwner(req, barnId)
  if (!owner.ok) return owner.response
  const action = body.action === 'reset' || body.action === 'remove' || body.action === 'ends' ? body.action : 'create'
  const sitter = body.kind === 'sitter'

  if (action === 'create') {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const login = typeof body.login === 'string' ? body.login : ''
    const password = typeof body.password === 'string' ? body.password : ''
    const problem = familyLoginError({ name, login, password })
    if (problem) return json(req, 400, { error: problem })
    const parsed = normalizeFamilyLogin(login)
    if (!parsed) return json(req, 400, { error: 'Use an email, or a username like keegan.' })

    const since = new Date(Date.now() - HOUR).toISOString()
    const { count, error: countError } = await owner.admin
      .from('family_logins')
      .select('id', { count: 'exact', head: true })
      .eq('barn_id', barnId)
      .gte('created_at', since)
    if (countError) return json(req, 500, { error: 'Could not add that login.' })
    if ((count ?? 0) >= 8) return json(req, 429, { error: 'Too many new logins this hour. Try again later.' })

    if (parsed.kind === 'username') {
      const taken = await usernameTaken(owner.admin, [parsed.value, ...usernameCandidates(parsed.value)])
      if (taken.has(parsed.value)) {
        return json(req, 409, { error: usernameTakenMessage(pickSuggestion(parsed.value, taken)) })
      }
    }

    const email = parsed.kind === 'email' ? parsed.value : familyLoginEmail(parsed.value, crypto.randomUUID().replace(/-/g, '').slice(0, 8))
    const created = await owner.admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name },
    })
    const userId = created.data.user?.id
    if (created.error || !userId) {
      const taken = /already|registered|exists/i.test(created.error?.message ?? '')
      return json(req, taken ? 409 : 500, { error: taken ? (parsed.kind === 'username' ? usernameTakenMessage() : 'That login is already in use.') : 'Could not add that login.' })
    }

    const endsOn = typeof body.endsOn === 'string' ? body.endsOn.trim() : ''
    const zone = await barnZone(owner.admin, barnId)
    const endsAt = sitter && endsOn ? endOfBarnDay(endsOn, zone) : null
    if (sitter && endsOn && !endsAt) return json(req, 400, { error: 'Pick a date, or leave it empty.' })
    const member = await owner.admin.from('members').insert({
      barn_id: barnId,
      user_id: userId,
      name,
      role: sitter ? 'sitter' : 'helper',
      ...(endsAt ? { ends_at: endsAt } : {}),
    }).select('id').single()
    if (member.error) {
      await owner.admin.auth.admin.deleteUser(userId)
      return json(req, 500, { error: 'Could not add that login.' })
    }

    const saved = await owner.admin.from('family_logins').insert({
      barn_id: barnId,
      user_id: userId,
      name,
      username: parsed.kind === 'username' ? parsed.value : null,
      email,
      ...(sitter ? { kind: 'sitter', ends_on: endsOn || null } : {}),
    }).select('id, name, username, email, created_at').single()
    if (saved.error) {
      // The member row is tied to the auth user, so deleting the user leaves nothing half made in the barn.
      await owner.admin.auth.admin.deleteUser(userId)
      return json(req, saved.error.code === '23505' ? 409 : 500, {
        error: saved.error.code === '23505' ? usernameTakenMessage() : 'Could not add that login.',
      })
    }
    try {
      return json(req, 200, { ok: true, login: publicLogin(saved.data) })
    } catch {
      return json(req, 200, { ok: true })
    }
  }

  const id = typeof body.id === 'string' ? body.id : ''
  if (!id) return json(req, 400, { error: 'Missing the helper login.' })
  const { data: row, error: rowError } = await owner.admin
    .from('family_logins')
    .select('id, user_id, barn_id, disabled_at')
    .eq('id', id)
    .eq('barn_id', barnId)
    .maybeSingle()
  if (rowError || !row) return json(req, 404, { error: 'That login is not in this barn.' })

  if (action === 'ends') {
    const endsOn = typeof body.endsOn === 'string' ? body.endsOn.trim() : ''
    const zone = await barnZone(owner.admin, barnId)
    const endsAt = endsOn ? endOfBarnDay(endsOn, zone) : null
    if (endsOn && !endsAt) return json(req, 400, { error: 'Pick a date, or leave it empty.' })
    const login = await owner.admin.from('family_logins').select('user_id, kind').eq('id', row.id).maybeSingle()
    if (login.error || !login.data || login.data.kind !== 'sitter') return json(req, 404, { error: 'That sitter is not in this barn.' })
    await owner.admin.from('family_logins').update({ ends_on: endsOn || null }).eq('id', row.id)
    await owner.admin.from('members').update({ ends_at: endsAt }).eq('barn_id', barnId).eq('user_id', login.data.user_id).is('removed_at', null)
    return json(req, 200, { ok: true })
  }

  if (action === 'reset') {
    const password = typeof body.password === 'string' ? body.password : ''
    if (password.length < 8 || password.length > 72) return json(req, 400, { error: 'Use at least 8 characters.' })
    if (row.disabled_at) return json(req, 409, { error: 'That login is turned off.' })
    const updated = await owner.admin.auth.admin.updateUserById(row.user_id, { password })
    if (updated.error) return json(req, 500, { error: 'Could not reset that password.' })
    await owner.admin.from('family_logins').update({ password_chosen_at: null }).eq('id', row.id)
    return json(req, 200, { ok: true })
  }

  const removedAt = new Date().toISOString()
  await owner.admin.from('members').update({ removed_at: removedAt }).eq('barn_id', barnId).eq('user_id', row.user_id)
  await owner.admin.from('family_logins').update({ disabled_at: removedAt }).eq('id', row.id)
  await owner.admin.auth.admin.updateUserById(row.user_id, { ban_duration: BAN })
  return json(req, 200, { ok: true })
})

/** Which of these usernames are already a helper, sitter or owner login anywhere. Case does not matter. */
async function usernameTaken(
  admin: { from(table: string): any },
  names: string[],
): Promise<Set<string>> {
  const taken = new Set<string>()
  const family = await admin.from('family_logins').select('username').in('username', names).is('disabled_at', null)
  const owners = await admin.from('owner_logins').select('username').in('username', names)
  for (const row of [...(family.data ?? []), ...(owners.data ?? [])] as { username?: string | null }[]) {
    if (row.username) taken.add(String(row.username).toLowerCase())
  }
  return taken
}

async function barnZone(admin: { from(table: string): { select(cols: string): { eq(col: string, value: string): { maybeSingle(): Promise<{ data: { timezone?: string | null } | null }> } } } }, barnId: string): Promise<string> {
  const { data } = await admin.from('barns').select('timezone').eq('id', barnId).maybeSingle()
  return data?.timezone?.trim() || 'America/New_York'
}

function publicLogin(row: { id?: string; name?: string; username?: string | null; email?: string; created_at?: string } | null) {
  if (!row) return null
  const synthetic = typeof row.email === 'string' && row.email.endsWith('@users.didyoufeed.com')
  return {
    id: row.id ?? '',
    name: row.name ?? '',
    username: row.username ?? null,
    email: synthetic ? null : row.email ?? null,
    createdAt: row.created_at ?? '',
  }
}
