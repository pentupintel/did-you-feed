// A sitter opens a note photo. They have no Supabase login.
// Supabase injects SUPABASE_SERVICE_ROLE_KEY. It is not in the app and not in SQL.
// The key is used only to check the sitter link and to sign a short-lived URL.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { json, preflight } from '../_shared/owner.ts'

Deno.serve(async (req) => {
  const early = preflight(req)
  if (early) return early
  if (req.method !== 'POST') return json(req, 405, { error: 'POST only.' })

  const url = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!url || !serviceKey) return json(req, 500, { error: 'Could not open the photo.' })

  let body: { token?: unknown; path?: unknown }
  try {
    body = await req.json()
  } catch {
    return json(req, 400, { error: 'Missing photo.' })
  }
  const token = typeof body.token === 'string' ? body.token.trim() : ''
  const path = typeof body.path === 'string' ? body.path.trim() : ''
  if (!token || !path || path.includes('..') || path.startsWith('/')) {
    return json(req, 400, { error: 'Missing photo.' })
  }

  const admin = createClient(url, serviceKey)
  const { data: allowed, error } = await admin.rpc('sitter_may_view_note_photo', {
    p_token: token,
    p_path: path,
  })
  if (error || allowed !== true) return json(req, 403, { error: 'That photo is not in this barn.' })

  const signed = await admin.storage.from('notes').createSignedUrl(path, 600)
  const signedUrl = signed.data?.signedUrl
  if (signed.error || typeof signedUrl !== 'string' || !signedUrl) {
    return json(req, 502, { error: 'Could not open the photo.' })
  }
  return json(req, 200, { url: signedUrl })
})
