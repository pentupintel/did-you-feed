import { BARN_NOTES_MAX, normalizeBarnNotes, type BarnNotes } from '../domain/barnNotes'
import { loadSnapshot } from './db'
import { supabase } from './supabase'

const KEY = 'dyf-barn-notes'

function storageKey(barnId: string): string {
  return `${KEY}:${barnId}`
}

export function readBarnNotes(barnId: string): BarnNotes | null {
  try {
    const raw = localStorage.getItem(storageKey(barnId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as BarnNotes
    if (!parsed || typeof parsed.body !== 'string' || !parsed.body.trim()) return null
    return { ...parsed, barnId, body: parsed.body.slice(0, BARN_NOTES_MAX) }
  } catch {
    return null
  }
}

function writeBarnNotes(notes: BarnNotes | null): void {
  if (!notes?.barnId) return
  if (!notes.body.trim()) localStorage.removeItem(storageKey(notes.barnId))
  else localStorage.setItem(storageKey(notes.barnId), JSON.stringify(notes))
}

export async function pullBarnNotes(barnId: string): Promise<BarnNotes | null> {
  const local = readBarnNotes(barnId)
  if (!supabase) return local
  const { data, error } = await supabase
    .from('barn_notes')
    .select('body, edited_name, updated_at')
    .eq('barn_id', barnId)
    .maybeSingle()
  if (error) return local
  if (!data || !String(data.body ?? '').trim()) {
    writeBarnNotes({ barnId, body: '', editedByName: '', editedAt: '' })
    return null
  }
  const notes: BarnNotes = {
    barnId,
    body: String(data.body).slice(0, BARN_NOTES_MAX),
    editedByName: String(data.edited_name ?? ''),
    editedAt: String(data.updated_at ?? new Date().toISOString()),
  }
  writeBarnNotes(notes)
  return notes
}

async function editorName(fallback: string): Promise<string> {
  const named = fallback.trim()
  if (!supabase) return named || 'Someone'
  const snap = await loadSnapshot()
  const barnId = snap.settings.barnId
  const { data: userData } = await supabase.auth.getUser()
  const userId = userData.user?.id
  if (userId && barnId) {
    const { data } = await supabase
      .from('members')
      .select('name')
      .eq('barn_id', barnId)
      .eq('user_id', userId)
      .is('removed_at', null)
      .maybeSingle()
    if (data?.name && String(data.name).trim()) return String(data.name).trim()
  }
  return named || 'Someone'
}

export async function saveBarnNotes(barnId: string, text: string, fallbackName: string): Promise<BarnNotes | null> {
  const body = normalizeBarnNotes(text)
  const editedByName = await editorName(fallbackName)
  const notes: BarnNotes = { barnId, body, editedByName, editedAt: new Date().toISOString() }
  writeBarnNotes(notes)
  if (supabase) {
    const { data: userData } = await supabase.auth.getUser()
    const { error } = await supabase.from('barn_notes').upsert({
      barn_id: barnId,
      body,
      edited_by: userData.user?.id ?? null,
      edited_name: editedByName,
      updated_at: notes.editedAt,
    })
    if (error) console.error('Could not save barn notes', error.message)
  }
  return body ? notes : null
}
