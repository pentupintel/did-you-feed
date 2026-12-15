import { loadSnapshot, saveHorse, saveSettings } from './db'
import { supabase } from './supabase'
import type { Horse } from '../domain/types'

const BUCKET = 'animal-photos'
const SIGNED_FOR_MS = 55 * 60 * 1000
export const PHOTO_MAX_EDGE = 1600
export const PHOTO_MAX_BYTES = 1_000_000

const signedCache = new Map<string, { url: string; expiresAt: number }>()
const uploading = new Set<string>()
let photoUploadHold = false

export function animalPhotoPath(barnId: string, animalId: string): string {
  return `${barnId}/${animalId}.jpg`
}

/** Extra photos stay in the same private bucket, under the barn folder the existing policy already allows. */
export function animalGalleryPath(barnId: string, animalId: string, photoId: string): string {
  return `${barnId}/${animalId}/${photoId}.jpg`
}

/** A photo that exists only on this phone still needs a shared copy. */
export function needsSharedPhoto(animal: { deletedAt?: string | null; photoPath?: string | null; photoDataUrl?: string | null }): boolean {
  return !animal.deletedAt && !animal.photoPath && Boolean(animal.photoDataUrl)
}

/** The bucket or its policies are not there yet. Keep the local photo and stop retrying until the next edit. */
export function photoColumnMissing(message: string): boolean {
  return /photo_path/i.test(message) && /schema cache|could not find|does not exist|column/i.test(message)
}

/** Contact columns are not in Supabase yet. Keep the names on this phone. */
export function vetColumnMissing(message: string): boolean {
  return /vet_name|vet_phone|farrier_name|farrier_phone|dentist_name|dentist_phone/i.test(message) &&
    /schema cache|could not find|does not exist|column/i.test(message)
}

/** A tappable phone link. Empty or punctuation-only numbers are not links. */
export function vetTelHref(phone: string | null | undefined): string | null {
  const trimmed = phone?.trim() ?? ''
  if (!trimmed) return null
  const compact = trimmed.replace(/[^\d+]/g, '')
  if (!compact.replace(/\D/g, '')) return null
  return `tel:${compact}`
}

export function photoStorageUnavailable(error: { message?: string; statusCode?: string | number; status?: number } | null): boolean {
  if (!error) return false
  const status = Number(error.status ?? error.statusCode)
  if (status === 401 || status === 403 || status === 404) return true
  const message = (error.message ?? '').toLowerCase()
  return (
    message.includes('bucket not found') ||
    message.includes('row-level security') ||
    message.includes('permission denied') ||
    message.includes('violates row-level security') ||
    message.includes('not found')
  )
}

/** A short reason for the profile. The full server error is logged separately. */
export function photoFailureReason(error: {
  message?: string
  statusCode?: string | number
  status?: number
  error?: string
  name?: string
} | null): string {
  const status = photoErrorStatus(error)
  const message = clipPhotoMessage(`${error?.message ?? ''} ${error?.error ?? ''}`.trim())
  const lower = message.toLowerCase()
  if (Number(status) === 413 || /too large|payload too large|maximum size|file size|exceeded/.test(lower)) return 'too large'
  if (status === '401' || status === '403' || /row-level security|permission denied|unauthorized|not authorized|violates/.test(lower)) {
    return `upload refused (${status}: ${message})`
  }
  if (/jwt/i.test(lower)) return `sign-in problem (${status}: ${message})`
  if (/mime|content-type|content type|invalid file type|heic|heif/.test(lower)) return 'unsupported type'
  if (/could not prepare|could not read the photo/.test(lower)) return 'could not prepare'
  if (/sign-in|session/.test(lower)) return 'sign-in missing'
  if (!message) return 'upload failed'
  return message
}

/** Prefer the storage statusCode. A 400 whose statusCode is 403 is a refusal, not a generic 400. */
export function photoErrorStatus(error: { statusCode?: string | number; status?: number } | null): string {
  const raw = error?.statusCode ?? error?.status
  if (raw === undefined || raw === null || raw === '') return ''
  const num = Number(raw)
  return Number.isFinite(num) ? String(num) : String(raw)
}

export function clipPhotoMessage(message: string): string {
  const clean = message.trim().replace(/\s+/g, ' ')
  return clean.length > 60 ? `${clean.slice(0, 57)}…` : clean
}

/** Missing token, or one that expires within a minute, has to be refreshed before the upload. */
export function accessTokenExpiresSoon(
  session: { access_token?: string | null; expires_at?: number | null } | null | undefined,
  nowSec: number,
): boolean {
  if (!session?.access_token) return true
  if (session.expires_at == null) return false
  return session.expires_at - nowSec < 60
}

export function photoFailureSentence(reason: string): string {
  return `The photo could not be stored for the barn (${reason}). It is still on this phone.`
}

/** Keep shrinking a JPEG until it is under 1MB. Null means the current size is small enough. */
export function shrinkJpegPlan(
  bytes: number,
  edge: number,
  quality: number,
): { edge: number; quality: number } | null {
  if (bytes <= PHOTO_MAX_BYTES) return null
  if (quality > 0.5) return { edge, quality: Math.round((quality - 0.12) * 100) / 100 }
  if (edge > 640) return { edge: Math.max(640, Math.round(edge * 0.75)), quality: 0.82 }
  return null
}

export function clearPhotoUploadHold(): void {
  photoUploadHold = false
}

export async function resizePhoto(dataUrl: string): Promise<{ blob: Blob; dataUrl: string }> {
  const image = await loadImage(dataUrl)
  let edge = PHOTO_MAX_EDGE
  let quality = 0.82
  let last: { blob: Blob; dataUrl: string } | null = null
  for (let attempt = 0; attempt < 8; attempt++) {
    const made = await renderJpeg(image, edge, quality)
    last = made
    const next = shrinkJpegPlan(made.blob.size, edge, quality)
    if (!next) return made
    edge = next.edge
    quality = next.quality
  }
  if (!last || last.blob.size > PHOTO_MAX_BYTES) throw new Error('Could not prepare the photo')
  return last
}

export function mergeAnimalPhoto(
  local: { photoDataUrl?: string | null; photoPath?: string | null },
  remote: { photoPath?: string | null },
): { photoDataUrl: string | null; photoPath: string | null } {
  const remotePath = remote.photoPath?.trim() || null
  return {
    photoDataUrl: local.photoDataUrl ?? null,
    photoPath: remotePath || local.photoPath?.trim() || null,
  }
}

type PhotoError = {
  message?: string
  statusCode?: string | number
  status?: number
  error?: string
  name?: string
}

export interface PhotoUploadClient {
  getUser(): Promise<{ userId: string | null; error: boolean }>
  refreshSession(): Promise<{ userId: string | null; accessToken: string | null; expiresAt: number | null; error: boolean }>
  getSession(): Promise<{ accessToken: string | null; expiresAt: number | null }>
  animalBarnId(animalId: string): Promise<string | null>
  memberBarnId(userId: string): Promise<string | null>
  ownedBarnId(userId: string): Promise<string | null>
  canUseBarn(userId: string, barnId: string): Promise<boolean>
  settingsBarnId(): Promise<string | null>
  correctSettingsBarnId(barnId: string): Promise<void>
  upload(path: string, bytes: Uint8Array): Promise<{ error: PhotoError | null }>
  nowSec(): number
}

/**
 * Upload the shared copy. The barn folder comes from the server, not from the phone's saved barn id.
 * JPEG bytes are sent with their type set. A failure leaves the phone copy in place.
 */
export async function uploadAnimalPhoto(
  animalId: string,
  blob: Blob,
  photoId?: string,
): Promise<{ ok: true; path: string } | { ok: false; message: string }> {
  if (!supabase) return { ok: false, message: photoFailureSentence('sign-in missing') }
  const client = supabase
  const result = await uploadPreparedPhoto(
    {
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
        const { data, error } = await client.from('animals').select('barn_id').eq('id', id).maybeSingle()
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
    },
    animalId,
    blob,
    photoId,
  )
  if (!result.ok && result.raw && photoStorageUnavailable(result.raw)) photoUploadHold = true
  if (!result.ok) return { ok: false, message: result.message }
  signedCache.delete(result.path)
  return { ok: true, path: result.path }
}

export async function uploadPreparedPhoto(
  client: PhotoUploadClient,
  animalId: string,
  blob: Blob,
  photoId?: string,
): Promise<{ ok: true; path: string } | { ok: false; message: string; raw?: PhotoError | null }> {
  let user = await client.getUser()
  if (user.error || !user.userId) {
    const refreshed = await client.refreshSession()
    if (refreshed.error || !refreshed.userId) return { ok: false, message: photoFailureSentence('sign-in missing') }
    user = { userId: refreshed.userId, error: false }
  }
  const userId = user.userId
  if (!userId) return { ok: false, message: photoFailureSentence('sign-in missing') }
  const session = await client.getSession()
  if (accessTokenExpiresSoon(session.accessToken ? { access_token: session.accessToken, expires_at: session.expiresAt } : null, client.nowSec())) {
    const refreshed = await client.refreshSession()
    if (refreshed.error || !refreshed.accessToken) return { ok: false, message: photoFailureSentence('sign-in missing') }
  }
  const serverBarnId =
    (await client.animalBarnId(animalId)) || (await client.memberBarnId(userId)) || (await client.ownedBarnId(userId))
  const settingsBarnId = await client.settingsBarnId()
  if (!serverBarnId) {
    console.error('Could not save the animal photo', {
      reason: 'no barn on the server',
      userId,
      resolvedBarnId: null,
      settingsBarnId,
      folder: null,
    })
    return { ok: false, message: photoFailureSentence('no barn on the server') }
  }
  let corrected = false
  if (serverBarnId !== settingsBarnId) {
    console.warn('Photo barn id does not match this phone', { settingsBarnId, serverBarnId })
    if (await client.canUseBarn(userId, serverBarnId)) {
      await client.correctSettingsBarnId(serverBarnId)
      corrected = true
    }
  }
  if (blob.size > PHOTO_MAX_BYTES) return { ok: false, message: photoFailureSentence('too large') }
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const path = photoId ? animalGalleryPath(serverBarnId, animalId, photoId) : animalPhotoPath(serverBarnId, animalId)
  let uploaded = await client.upload(path, bytes)
  if (uploaded.error && corrected && retryablePhotoStatus(uploaded.error)) uploaded = await client.upload(path, bytes)
  if (uploaded.error) {
    const reason = photoFailureReason(uploaded.error)
    console.error('Could not save the animal photo', {
      reason,
      userId,
      resolvedBarnId: serverBarnId,
      settingsBarnId,
      folder: serverBarnId,
      name: uploaded.error.name,
      status: uploaded.error.status,
      statusCode: uploaded.error.statusCode,
      message: uploaded.error.message,
    })
    return { ok: false, message: photoFailureSentence(reason), raw: uploaded.error }
  }
  return { ok: true, path }
}

function retryablePhotoStatus(error: PhotoError): boolean {
  const status = photoErrorStatus(error)
  return status === '400' || status === '403'
}

export async function signedAnimalPhoto(path: string): Promise<string | null> {
  const cached = signedCache.get(path)
  if (cached && cached.expiresAt > Date.now() + 30_000) return cached.url
  if (!supabase) return null
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60)
  if (error || !data?.signedUrl) {
    if (error) console.error('Could not open the animal photo', error)
    return null
  }
  signedCache.set(path, { url: data.signedUrl, expiresAt: Date.now() + SIGNED_FOR_MS })
  return data.signedUrl
}

/** Upload local-only photos, including ones added before sharing existed. Failures stay local and retry later. */
export async function migrateLocalAnimalPhotos(): Promise<'ok' | 'retry' | 'unavailable'> {
  if (!supabase || photoUploadHold) return photoUploadHold ? 'unavailable' : 'ok'
  const snap = await loadSnapshot()
  let retry = false
  for (const animal of snap.horses) {
    if (!needsSharedPhoto(animal) || uploading.has(animal.id)) continue
    uploading.add(animal.id)
    try {
      const resized = await resizePhoto(animal.photoDataUrl!)
      const uploaded = await uploadAnimalPhoto(animal.id, resized.blob)
      if (!uploaded.ok) {
        if (photoUploadHold) return 'unavailable'
        retry = true
        continue
      }
      await saveHorse({ ...animal, photoDataUrl: resized.dataUrl, photoPath: uploaded.path })
    } catch (error) {
      console.error('Could not save the animal photo', error)
      retry = true
    } finally {
      uploading.delete(animal.id)
    }
  }
  return retry ? 'retry' : 'ok'
}

export async function shareAnimalPhoto(
  animalId: string,
  dataUrl: string,
): Promise<{ dataUrl: string; photoPath: string | null; error: string | null }> {
  const resized = await resizePhoto(dataUrl)
  const uploaded = await uploadAnimalPhoto(animalId, resized.blob)
  if (!uploaded.ok) return { dataUrl: resized.dataUrl, photoPath: null, error: uploaded.message }
  return { dataUrl: resized.dataUrl, photoPath: uploaded.path, error: null }
}

/** An extra photo, stored beside the profile picture in the same bucket. */
export async function shareGalleryPhoto(
  animalId: string,
  photoId: string,
  dataUrl: string,
): Promise<{ dataUrl: string; photoPath: string | null; error: string | null }> {
  const resized = await resizePhoto(dataUrl)
  const uploaded = await uploadAnimalPhoto(animalId, resized.blob, photoId)
  if (!uploaded.ok) return { dataUrl: resized.dataUrl, photoPath: null, error: uploaded.message }
  return { dataUrl: resized.dataUrl, photoPath: uploaded.path, error: null }
}

async function renderJpeg(image: HTMLImageElement, edge: number, quality: number): Promise<{ blob: Blob; dataUrl: string }> {
  const scale = Math.min(1, edge / Math.max(image.width, image.height))
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not prepare the photo')
  context.drawImage(image, 0, 0, width, height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((file) => resolve(file), 'image/jpeg', quality))
  if (!blob) throw new Error('Could not prepare the photo')
  return { blob, dataUrl: await blobToDataUrl(blob) }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not read the photo'))
    image.src = src
  })
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Could not read the photo'))
    reader.readAsDataURL(blob)
  })
}

export type AnimalPhotoSource = Pick<Horse, 'photoPath' | 'photoDataUrl'>
