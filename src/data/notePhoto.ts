import { loadSnapshot, setCompletionPhoto } from './db'
import { uploadPreparedPhoto, resizePhoto, photoFailureReason, photoFailureSentence, type PhotoUploadClient } from './animalPhoto'
import { supabase } from './supabase'

const BUCKET = 'notes'

export function notePhotoPath(barnId: string, noteId: string): string {
  return `${barnId}/${noteId}.jpg`
}

export function sitterNotePhotoPath(ticketId: string, noteId: string): string {
  return `${ticketId}/${noteId}.jpg`
}

/** A revoked or expired sitter link cannot attach or open a barn photo. */
export function sitterLinkOpen(link: { revokedAt?: string | null; expiresAt: string }, nowIso: string): boolean {
  if (link.revokedAt) return false
  return link.expiresAt > nowIso
}

/** The phone copy stays when the barn upload does not return a path. */
export function keptNotePhoto(input: {
  dataUrl: string
  photoPath: string | null
  error: string | null
}): { dataUrl: string; photoPath: string | null } {
  if (input.error || !input.photoPath) return { dataUrl: input.dataUrl, photoPath: null }
  return { dataUrl: input.dataUrl, photoPath: input.photoPath }
}

export async function shareNotePhoto(
  noteId: string,
  dataUrl: string,
): Promise<{ dataUrl: string; photoPath: string | null; error: string | null }> {
  const resized = await resizePhoto(dataUrl)
  if (!supabase) return { dataUrl: resized.dataUrl, photoPath: null, error: photoFailureSentence('sign-in missing') }
  const uploaded = await uploadPreparedPhoto(notesMemberClient(), noteId, resized.blob)
  if (!uploaded.ok) return { ...keptNotePhoto({ dataUrl: resized.dataUrl, photoPath: null, error: uploaded.message }), error: uploaded.message }
  return { dataUrl: resized.dataUrl, photoPath: uploaded.path, error: null }
}

export async function uploadSitterNotePhoto(
  ticketId: string,
  noteId: string,
  dataUrl: string,
): Promise<{ dataUrl: string; photoPath: string | null; error: string | null }> {
  const resized = await resizePhoto(dataUrl)
  if (!supabase) return { dataUrl: resized.dataUrl, photoPath: null, error: photoFailureSentence('sign-in missing') }
  const path = sitterNotePhotoPath(ticketId, noteId)
  const bytes = new Uint8Array(await resized.blob.arrayBuffer())
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, {
    contentType: 'image/jpeg',
    upsert: false,
  })
  if (error) {
    console.error('Could not save the note photo', { message: error.message, status: error.status, statusCode: error.statusCode, path })
    const message = photoFailureSentence(photoFailureReason(error))
    return { ...keptNotePhoto({ dataUrl: resized.dataUrl, photoPath: null, error: message }), error: message }
  }
  return { dataUrl: resized.dataUrl, photoPath: path, error: null }
}

export async function signedNotePhoto(path: string): Promise<string | null> {
  if (!supabase) return null
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60)
  if (error || !data?.signedUrl) return null
  return data.signedUrl
}

/** A sitter opens a barn photo through the edge function. Members use signedNotePhoto. */
export async function sitterNotePhotoUrl(token: string, path: string): Promise<string | null> {
  if (!supabase) return null
  const { data, error } = await supabase.functions.invoke('sitter-note-photo', {
    body: { token, path },
  })
  if (error || !data || typeof data !== 'object') return null
  const url = (data as { url?: unknown }).url
  return typeof url === 'string' && url ? url : null
}

/** First folder must be this barn, or a ticket that belongs to this barn. */
export function sitterPhotoPathAllowed(barnId: string, path: string, ticketBarnId: string | null): boolean {
  if (!path || path.includes('..') || path.startsWith('/')) return false
  const folder = path.split('/')[0] ?? ''
  if (!folder) return false
  if (folder === barnId) return true
  return ticketBarnId === barnId
}

/** Upload note photos that are still only on this phone. */
export async function migrateLocalNotePhotos(): Promise<void> {
  if (!supabase) return
  const snap = await loadSnapshot()
  for (const row of snap.completions) {
    if (row.deletedAt || row.photoPath || !row.photoDataUrl) continue
    const shared = await shareNotePhoto(row.id, row.photoDataUrl)
    if (shared.photoPath) await setCompletionPhoto(row.id, { photoDataUrl: shared.dataUrl, photoPath: shared.photoPath })
  }
}

function notesMemberClient(): PhotoUploadClient {
  const client = supabase!
  return {
    async getUser() {
      const { data, error } = await client.auth.getUser()
      return { userId: data.user?.id ?? null, error: Boolean(error) }
    },
    async refreshSession() {
      const { data, error } = await client.auth.refreshSession()
      return {
        userId: data.user?.id ?? null,
        accessToken: data.session?.access_token ?? null,
        expiresAt: data.session?.expires_at ?? null,
        error: Boolean(error),
      }
    },
    async getSession() {
      const { data } = await client.auth.getSession()
      return { accessToken: data.session?.access_token ?? null, expiresAt: data.session?.expires_at ?? null }
    },
    async animalBarnId(id) {
      const { data, error } = await client.from('completions').select('barn_id').eq('id', id).maybeSingle()
      if (error || !data?.barn_id) return null
      return String(data.barn_id)
    },
    async memberBarnId(userId) {
      const { data, error } = await client.from('members').select('barn_id').eq('user_id', userId).is('removed_at', null).limit(1)
      if (error || !data?.[0]?.barn_id) return null
      return String(data[0].barn_id)
    },
    async ownedBarnId(userId) {
      const { data, error } = await client.from('barns').select('id').eq('owner_id', userId).limit(1)
      if (error || !data?.[0]?.id) return null
      return String(data[0].id)
    },
    async canUseBarn(userId, barnId) {
      const member = await client.from('members').select('barn_id').eq('user_id', userId).eq('barn_id', barnId).is('removed_at', null).limit(1)
      if (!member.error && member.data && member.data.length > 0) return true
      const owned = await client.from('barns').select('id').eq('id', barnId).eq('owner_id', userId).limit(1)
      return !owned.error && Boolean(owned.data && owned.data.length > 0)
    },
    async settingsBarnId() {
      const snap = await loadSnapshot()
      return snap.settings.barnId ?? null
    },
    async correctSettingsBarnId(barnId) {
      const { saveSettings } = await import('./db')
      const snap = await loadSnapshot()
      await saveSettings({ ...snap.settings, barnId })
    },
    async upload(path, bytes) {
      const { error } = await client.storage.from(BUCKET).upload(path, bytes, {
        contentType: 'image/jpeg',
        upsert: true,
      })
      return { error }
    },
    nowSec: () => Math.floor(Date.now() / 1000),
  }
}
