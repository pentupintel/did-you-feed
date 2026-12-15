// The barn owner sets a new password. Nothing is emailed, and the password is not logged.
import { json, preflight, readBarnId, requireOwner } from '../_shared/owner.ts'
import { familyPasswordOk } from '../../../src/domain/familyLogin.ts'

const OTHER_BARN = 'This person uses their login in another barn too. Ask them to change it from their Profile.'

Deno.serve(async (req) => {
  const early = preflight(req)
  if (early) return early
  if (req.method !== 'POST') return json(req, 405, { error: 'POST only.' })

  let body: { barnId?: unknown; memberId?: unknown; password?: unknown }
  try {
    body = await req.json()
  } catch {
    return json(req, 400, { error: 'Missing the person.' })
  }
  const barnId = readBarnId(body.barnId)
  const memberId = typeof body.memberId === 'string' ? body.memberId : ''
  const password = typeof body.password === 'string' ? body.password : ''
  if (!barnId) return json(req, 400, { error: 'Missing the barn.' })
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(memberId)) {
    return json(req, 400, { error: 'Missing the person.' })
  }
  if (!familyPasswordOk(password)) return json(req, 400, { error: 'Use at least 8 characters.' })

  const owner = await requireOwner(req, barnId)
  if (!owner.ok) return owner.response

  try {
    const { data: member, error } = await owner.admin
      .from('members')
      .select('user_id, role, removed_at, ends_at')
      .eq('id', memberId)
      .eq('barn_id', barnId)
      .maybeSingle()
    if (error || !member || member.removed_at || !member.user_id) {
      return json(req, 404, { error: 'That person is not in this barn.' })
    }
    const ended = member.role === 'sitter' && member.ends_at && new Date(String(member.ends_at)).getTime() <= Date.now()
    if (ended) return json(req, 404, { error: 'That person is not in this barn.' })
    if (member.role === 'owner' || member.user_id === owner.userId) {
      return json(req, 403, { error: 'The owner changes that password from Profile.' })
    }

    const userId = String(member.user_id)
    const [{ data: otherMembers, error: memberError }, { data: otherBarns, error: barnError }] = await Promise.all([
      owner.admin.from('members').select('id, role, ends_at').eq('user_id', userId).is('removed_at', null).neq('barn_id', barnId),
      owner.admin.from('barns').select('id').eq('owner_id', userId).neq('id', barnId).is('deleted_at', null),
    ])
    if (memberError || barnError) return json(req, 500, { error: 'Could not change that password.' })
    const activeElsewhere = (otherMembers ?? []).some((row: { role?: string | null; ends_at?: string | null }) => {
      if (row.role === 'sitter' && row.ends_at && new Date(String(row.ends_at)).getTime() <= Date.now()) return false
      return true
    })
    if (activeElsewhere || (otherBarns ?? []).length > 0) return json(req, 409, { error: OTHER_BARN })

    const updated = await owner.admin.auth.admin.updateUserById(userId, { password })
    if (updated.error) return json(req, 500, { error: 'Could not change that password.' })
    return json(req, 200, { ok: true })
  } catch {
    return json(req, 500, { error: 'Could not change that password.' })
  }
})
