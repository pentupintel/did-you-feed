import { journalPhotoPath, journalPhotoUploadMessage } from '../domain/journalNotes'
import { photoFailureReason, resizePhoto } from './animalPhoto'
import { supabase } from './supabase'

/** Private bucket, one folder per barn: barnId/noteId/photoId.jpg. Same rules as feed photos. */
const BUCKET = 'journal-photos'
const SIGNED_FOR_MS = 50 * 60 * 1000
const signed = new Map<string, { url: string; expiresAt: number }>()

/** False only in the phone-only demo mode with no barn server; the photo picker hides there. */
export function journalPhotosOnline(): boolean {
  return Boolean(supabase)
}

/** Shrinks the picture on the phone before anything is sent. */
export async function prepareJournalPhoto(dataUrl: string): Promise<{ blob: Blob; dataUrl: string }> {
  return resizePhoto(dataUrl)
}

/** Stores one note photo. A new photo id means a new file, so nobody overwrites another person's picture. */
export async function uploadJournalPhoto(
  barnId: string,
  noteId: string,
  photoId: string,
  blob: Blob,
): Promise<{ path: string } | { error: string }> {
  if (!supabase) return { error: journalPhotoUploadMessage('sign-in missing') }
  const path = journalPhotoPath(barnId, noteId, photoId)
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, {
    contentType: 'image/jpeg',
    upsert: false,
  })
  if (!error) return { path }
  const raw = error as { message?: string; statusCode?: string | number; status?: number; error?: string }
  if (/already exists|duplicate/i.test(String(raw.message ?? '') + ' ' + String(raw.error ?? ''))) return { path }
  console.error('Could not save the note photo', { message: raw.message, status: raw.status, statusCode: raw.statusCode, path })
  return { error: journalPhotoUploadMessage(photoFailureReason(raw), String(raw.message ?? '') + ' ' + String(raw.error ?? '')) }
}

export async function signedJournalPhoto(path: string): Promise<string | null> {
  const cached = signed.get(path)
  if (cached && cached.expiresAt > Date.now() + 30_000) return cached.url
  if (!supabase || !path) return null
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60)
  if (error || !data?.signedUrl) return null
  signed.set(path, { url: data.signedUrl, expiresAt: Date.now() + SIGNED_FOR_MS })
  return data.signedUrl
}
