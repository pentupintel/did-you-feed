import {
  gallerySeedFromProfile,
  liveAnimalPhotos,
  profileFromGallery,
  withProfilePath,
  type AnimalGalleryPhoto,
} from '../domain/animalGallery'
import { signedAnimalPhoto } from './animalPhoto'
import { deleteStoredAnimalPhoto, listStoredAnimalPhotos, loadSnapshot, saveHorse, writeAnimalPhoto } from './db'
import { missingTable, supabase } from './supabase'
import type { Horse } from '../domain/types'

function rowFromRemote(row: Record<string, unknown>): AnimalGalleryPhoto {
  return {
    id: String(row.id),
    animalId: String(row.animal_id),
    barnId: String(row.barn_id),
    path: row.path ? String(row.path) : null,
    dataUrl: null,
    position: Number(row.position ?? 0),
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  }
}

function remoteFrom(photo: AnimalGalleryPhoto) {
  return {
    id: photo.id,
    barn_id: photo.barnId,
    animal_id: photo.animalId,
    path: photo.path,
    position: photo.position,
    deleted_at: photo.deletedAt,
    created_at: photo.createdAt,
    updated_at: photo.updatedAt,
  }
}

export async function loadAnimalGallery(animal: Pick<Horse, 'id' | 'photoPath' | 'photoDataUrl'>): Promise<AnimalGalleryPhoto[]> {
  const snap = await loadSnapshot()
  const barnId = snap.settings.barnId ?? ''
  const stored = await listStoredAnimalPhotos(animal.id)
  let photos = withProfilePath(stored, animal.photoPath ?? null)
  if (photos !== stored) {
    const linked = liveAnimalPhotos(photos)[0]
    if (linked) await writeAnimalPhoto(linked)
  }
  if (liveAnimalPhotos(photos).length === 0 && (animal.photoPath || animal.photoDataUrl)) {
    const seed = gallerySeedFromProfile({
      animalId: animal.id,
      barnId,
      photoPath: animal.photoPath,
      photoDataUrl: animal.photoDataUrl,
      now: new Date().toISOString(),
    })
    if (seed) {
      await writeAnimalPhoto(seed)
      photos = [...photos, seed]
    }
  }
  return photos
}

export async function pullAnimalGallery(animalId: string): Promise<AnimalGalleryPhoto[] | null> {
  if (!supabase) return null
  const { data, error } = await supabase.from('animal_photos').select('*').eq('animal_id', animalId)
  if (error) {
    if (!missingTable(error)) console.error('Could not load animal photos', error)
    return null
  }
  const local = await listStoredAnimalPhotos(animalId)
  const remote = (data ?? []).map((row) => rowFromRemote(row as Record<string, unknown>))
  const remoteIds = new Set(remote.map((photo) => photo.id))
  const remotePaths = new Set(remote.map((photo) => photo.path).filter((path): path is string => Boolean(path)))
  const extras = local.filter((photo) => !remoteIds.has(photo.id) && !(photo.path && remotePaths.has(photo.path)))
  const merged = [
    ...remote.map((photo) => {
      const twin = local.find((row) => row.id === photo.id) ?? local.find((row) => row.path && row.path === photo.path)
      return { ...photo, dataUrl: twin?.dataUrl ?? null }
    }),
    ...extras,
  ]
  for (const photo of local) {
    if (!merged.some((row) => row.id === photo.id)) await deleteStoredAnimalPhoto(photo.id)
  }
  for (const photo of merged) await writeAnimalPhoto(photo)
  return merged
}

async function pushAnimalPhoto(photo: AnimalGalleryPhoto): Promise<void> {
  if (!supabase || !photo.barnId) return
  const { error } = await supabase.from('animal_photos').upsert(remoteFrom(photo))
  if (error && !missingTable(error)) console.error('Could not save the animal photo', error)
}

export async function rememberAnimalPhotos(photos: AnimalGalleryPhoto[]): Promise<void> {
  for (const photo of photos) {
    await writeAnimalPhoto(photo)
    await pushAnimalPhoto(photo)
  }
}

/** Keep animals.photo_path equal to whichever photo is first. */
export async function syncProfilePicture(animal: Horse, photos: AnimalGalleryPhoto[]): Promise<void> {
  const profile = profileFromGallery(photos)
  const dataUrl = profile.photoDataUrl ?? (profile.photoPath && profile.photoPath === (animal.photoPath ?? null) ? animal.photoDataUrl ?? null : null)
  if ((animal.photoPath ?? null) === profile.photoPath && (animal.photoDataUrl ?? null) === dataUrl) return
  await saveHorse({
    ...animal,
    photoPath: profile.photoPath,
    photoDataUrl: dataUrl,
    updatedAt: new Date().toISOString(),
  })
}

export async function openAnimalPhoto(photo: AnimalGalleryPhoto): Promise<string | null> {
  if (photo.dataUrl) return photo.dataUrl
  if (photo.path) return signedAnimalPhoto(photo.path)
  return null
}

