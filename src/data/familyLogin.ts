import { familySaveResult } from '../domain/familyLogin'
import { supabase } from './supabase'

export interface FamilyLoginRow {
  id: string
  name: string
  username: string | null
  email: string | null
  userId: string | null
}

async function functionFailure(error: unknown): Promise<{ status: number | null; message: string | null }> {
  const context =
    error && typeof error === 'object' && 'context' in error ? (error as { context?: unknown }).context : undefined
  const status =
    context && typeof context === 'object' && 'status' in context && typeof (context as { status?: unknown }).status === 'number'
      ? (context as { status: number }).status
      : null
  if (context && typeof context === 'object' && !(typeof Response !== 'undefined' && context instanceof Response)) {
    const direct = (context as { error?: unknown; message?: unknown }).error
    if (typeof direct === 'string' && direct.trim()) return { status, message: direct.trim() }
  }
  const response = typeof Response !== 'undefined' && context instanceof Response ? context.clone() : null
  if (!response) return { status, message: null }
  try {
    const body = (await response.json()) as { error?: unknown }
    return { status: status ?? response.status, message: typeof body.error === 'string' ? body.error : null }
  } catch {
    return { status: status ?? response.status, message: null }
  }
}

export async function resolveFamilyUsername(username: string): Promise<string | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('resolve_family_username', { p_username: username.trim() })
  if (error || typeof data !== 'string' || !data.includes('@')) return null
  return data
}

export async function familyPasswordPrompt(): Promise<boolean> {
  if (!supabase) return false
  const { data, error } = await supabase.rpc('family_password_prompt')
  if (error) return false
  return data === true
}

export async function settleFamilyPassword(): Promise<void> {
  if (!supabase) return
  await supabase.rpc('settle_family_password')
}

export async function chooseFamilyPassword(password: string): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!supabase) return { ok: false, message: "Sign-in isn't available right now." }
  const { error } = await supabase.auth.updateUser({ password })
  if (error) return { ok: false, message: 'Could not save that password.' }
  await settleFamilyPassword()
  return { ok: true }
}

export interface SitterLoginRow extends FamilyLoginRow {
  endsOn: string | null
}

export async function listSitterLogins(barnId: string): Promise<SitterLoginRow[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('family_logins')
    .select('id, name, username, email, user_id, disabled_at, kind, ends_on')
    .eq('barn_id', barnId)
    .eq('kind', 'sitter')
    .is('disabled_at', null)
    .order('created_at', { ascending: true })
  if (error || !data) return []
  return data.map((row) => {
    const rawEmail = typeof row.email === 'string' ? row.email : ''
    const email = rawEmail.endsWith('@users.didyoufeed.com') || rawEmail.endsWith('@users.didyoufeed.invalid') ? null : rawEmail
    return {
      id: String(row.id),
      name: String(row.name ?? ''),
      username: row.username ? String(row.username) : null,
      email: email ? String(email) : null,
      userId: row.user_id ? String(row.user_id) : null,
      endsOn: row.ends_on ? String(row.ends_on).slice(0, 10) : null,
    }
  })
}

export async function loadEndedSitting(): Promise<{ barn: string; endedOn: string } | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('my_ended_sitting')
  if (error || !data || typeof data !== 'object') return null
  const row = data as { barn?: unknown; endedOn?: unknown }
  const barn = typeof row.barn === 'string' ? row.barn.trim() : ''
  const endedOn = typeof row.endedOn === 'string' ? row.endedOn.trim() : ''
  if (!barn || !endedOn) return null
  return { barn, endedOn }
}

export async function listFamilyLogins(barnId: string): Promise<FamilyLoginRow[]> {
  if (!supabase) return []
  const withKind = await supabase
    .from('family_logins')
    .select('id, name, username, email, user_id, disabled_at, kind')
    .eq('barn_id', barnId)
    .is('disabled_at', null)
    .order('created_at', { ascending: true })
  const query = withKind.error && /kind/i.test(withKind.error.message ?? '')
    ? await supabase
        .from('family_logins')
        .select('id, name, username, email, user_id, disabled_at')
        .eq('barn_id', barnId)
        .is('disabled_at', null)
        .order('created_at', { ascending: true })
    : withKind
  if (query.error || !query.data) return []
  return query.data.filter((row) => !('kind' in row) || row.kind !== 'sitter').map((row) => {
    const rawEmail = typeof row.email === 'string' ? row.email : ''
    const email = rawEmail.endsWith('@users.didyoufeed.com') || rawEmail.endsWith('@users.didyoufeed.invalid') ? null : rawEmail
    return {
      id: String(row.id),
      name: String(row.name ?? ''),
      username: row.username ? String(row.username) : null,
      email: email ? String(email) : null,
      userId: 'user_id' in row && row.user_id ? String(row.user_id) : null,
    }
  })
}

export async function saveFamilyLogin(input: {
  action: 'create' | 'reset' | 'remove' | 'ends'
  barnId: string
  name?: string
  login?: string
  password?: string
  id?: string
  kind?: 'helper' | 'sitter'
  endsOn?: string | null
}): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!supabase) return { ok: false, message: "Sign-in isn't available right now." }
  const { data, error } = await supabase.functions.invoke('family-login', { body: input })
  const failure = error ? await functionFailure(error) : { status: null, message: null }
  return familySaveResult({ data, status: failure.status, errorMessage: failure.message })
}
