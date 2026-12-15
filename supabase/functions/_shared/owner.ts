import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaderMap } from '../../../src/domain/billing.ts'

const barnIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function corsHeaders(req: Request): Record<string, string> {
  return corsHeaderMap(req.headers.get('Origin'), Deno.env.get('APP_ORIGINS') ?? '')
}

/** JSON with CORS on every status, including errors. Allow-Origin is set only for an allowlisted Origin. */
export function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  })
}

/** Browser preflight. 204, same CORS headers as the POST responses. */
export function preflight(req: Request): Response | null {
  if (req.method !== 'OPTIONS') return null
  return new Response(null, { status: 204, headers: corsHeaders(req) })
}

export function readBarnId(value: unknown): string | null {
  return typeof value === 'string' && barnIdPattern.test(value) ? value : null
}

/** Any signed-in person. Returns the service-role client, who they are, and the raw token (to end their sessions). */
export async function requireSignedIn(
  req: Request,
): Promise<{ ok: true; admin: SupabaseClient; userId: string; token: string } | { ok: false; response: Response }> {
  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  if (!url || !serviceKey || !token) return { ok: false, response: json(req, 401, { error: 'Sign in first.' }) }
  const admin = createClient(url, serviceKey)
  const { data, error } = await admin.auth.getUser(token)
  const userId = data.user?.id
  if (error || !userId) return { ok: false, response: json(req, 401, { error: 'Sign in first.' }) }
  return { ok: true, admin, userId, token }
}

/** The signed-in person must own this barn. The service role is the one Supabase injects. */
export async function requireOwner(
  req: Request,
  barnId: string,
): Promise<{ ok: true; admin: SupabaseClient; userId: string; email: string | null } | { ok: false; response: Response }> {
  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const header = req.headers.get('Authorization') ?? ''
  const token = header.replace(/^Bearer\s+/i, '').trim()
  if (!url || !serviceKey || !token) return { ok: false, response: json(req, 401, { error: 'Sign in first.' }) }

  const admin = createClient(url, serviceKey)
  const { data, error } = await admin.auth.getUser(token)
  const userId = data.user?.id
  if (error || !userId) return { ok: false, response: json(req, 401, { error: 'Sign in first.' }) }

  const [{ data: member }, { data: barn }] = await Promise.all([
    admin.from('members').select('role, removed_at').eq('barn_id', barnId).eq('user_id', userId).maybeSingle(),
    admin.from('barns').select('owner_id').eq('id', barnId).maybeSingle(),
  ])
  const ownerMember = member && !member.removed_at && member.role === 'owner'
  const ownerRow = barn?.owner_id === userId
  if (!ownerMember && !ownerRow) {
    console.error('owner check failed', { barnId, userId, hasMember: Boolean(member), hasBarn: Boolean(barn) })
    return { ok: false, response: json(req, 403, { error: 'Only the barn owner can do that.' }) }
  }
  return { ok: true, admin, userId, email: data.user?.email ?? null }
}
