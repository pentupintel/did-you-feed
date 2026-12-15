import { photoFailureReason, photoFailureSentence, resizePhoto } from './animalPhoto'
import { loadSnapshot, saveFeedLine } from './db'
import type { FeedLine } from '../domain/types'
import { supabase } from './supabase'

const BUCKET = 'feed-photos'

export function feedPhotoPath(barnId: string, lineId: string, slot: number): string {
  return `${barnId}/${lineId}/${slot}.jpg`
}

export async function signedFeedPhoto(path: string): Promise<string | null> {
  if (!supabase || !path) return null
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60)
  if (error || !data?.signedUrl) return null
  return data.signedUrl
}

/** Compress and store one feed photo. The phone copy stays when the barn upload does not. */
export async function shareFeedPhoto(
  lineId: string,
  slot: number,
  dataUrl: string,
): Promise<{ dataUrl: string; path: string | null; error: string | null }> {
  const resized = await resizePhoto(dataUrl)
  const snap = await loadSnapshot()
  const barnId = snap.settings.barnId
  if (!supabase || !barnId) return { dataUrl: resized.dataUrl, path: null, error: photoFailureSentence('sign-in missing') }
  const path = feedPhotoPath(barnId, lineId, slot)
  const bytes = new Uint8Array(await resized.blob.arrayBuffer())
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, {
    contentType: 'image/jpeg',
    upsert: true,
  })
  if (error) {
    console.error('Could not save the feed photo', error.message)
    return { dataUrl: resized.dataUrl, path: null, error: photoFailureSentence(photoFailureReason(error)) }
  }
  return { dataUrl: resized.dataUrl, path, error: null }
}

/** Upload feed photos that are still only on this phone. */
export async function migrateLocalFeedPhotos(): Promise<void> {
  if (!supabase) return
  const snap = await loadSnapshot()
  for (const line of snap.feedLines ?? []) {
    if (line.deletedAt) continue
    let changed = false
    const photos = []
    for (const photo of line.photos) {
      if (photo.path || !photo.dataUrl) {
        photos.push(photo)
        continue
      }
      const shared = await shareFeedPhoto(line.id, photo.slot, photo.dataUrl)
      photos.push({ ...photo, dataUrl: shared.dataUrl, path: shared.path })
      if (shared.path) changed = true
    }
    if (changed) await saveFeedLine({ ...line, photos })
  }
}

export type { FeedLine }
