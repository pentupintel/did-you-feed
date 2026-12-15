export const ANIMAL_PHOTO_CAP = 6

export interface AnimalGalleryPhoto {
  id: string
  animalId: string
  barnId: string
  path: string | null
  dataUrl: string | null
  position: number
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export function liveAnimalPhotos(photos: AnimalGalleryPhoto[]): AnimalGalleryPhoto[] {
  return photos
    .filter((photo) => !photo.deletedAt)
    .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt))
}

export function canAddAnimalPhoto(photos: AnimalGalleryPhoto[]): boolean {
  return liveAnimalPhotos(photos).length < ANIMAL_PHOTO_CAP
}

export function profileFromGallery(photos: AnimalGalleryPhoto[]): { photoPath: string | null; photoDataUrl: string | null } {
  const first = liveAnimalPhotos(photos)[0]
  return { photoPath: first?.path ?? null, photoDataUrl: first?.dataUrl ?? null }
}

/** The current profile picture becomes photo #1 when the gallery is still empty. */
export function gallerySeedFromProfile(input: {
  animalId: string
  barnId: string
  photoPath?: string | null
  photoDataUrl?: string | null
  now: string
}): AnimalGalleryPhoto | null {
  if (!input.photoPath && !input.photoDataUrl) return null
  return {
    id: crypto.randomUUID(),
    animalId: input.animalId,
    barnId: input.barnId,
    path: input.photoPath ?? null,
    dataUrl: input.photoDataUrl ?? null,
    position: 0,
    deletedAt: null,
    createdAt: input.now,
    updatedAt: input.now,
  }
}

export function addAnimalPhoto(
  photos: AnimalGalleryPhoto[],
  photo: AnimalGalleryPhoto,
): { photos: AnimalGalleryPhoto[]; added: boolean } {
  if (!canAddAnimalPhoto(photos)) return { photos, added: false }
  const position = liveAnimalPhotos(photos).length
  return { photos: [...photos, { ...photo, position, deletedAt: null }], added: true }
}

/** A lone photo with no file path picks up the animal's current profile path. */
export function withProfilePath(photos: AnimalGalleryPhoto[], photoPath: string | null): AnimalGalleryPhoto[] {
  const live = liveAnimalPhotos(photos)
  if (live.length !== 1 || live[0].path || !photoPath) return photos
  return photos.map((photo) => (photo.id === live[0].id ? { ...photo, path: photoPath } : photo))
}

export function makeProfilePhoto(photos: AnimalGalleryPhoto[], id: string, now: string): AnimalGalleryPhoto[] {
  const live = liveAnimalPhotos(photos)
  if (!live.some((photo) => photo.id === id)) return photos
  const ordered = [live.find((photo) => photo.id === id)!, ...live.filter((photo) => photo.id !== id)]
  const positions = new Map(ordered.map((photo, index) => [photo.id, index]))
  return photos.map((photo) =>
    positions.has(photo.id) ? { ...photo, position: positions.get(photo.id)!, updatedAt: now } : photo,
  )
}

/** Soft-delete one photo. The next one becomes the profile picture. */
export function removeAnimalPhoto(photos: AnimalGalleryPhoto[], id: string, now: string): AnimalGalleryPhoto[] {
  const marked = photos.map((photo) => (photo.id === id ? { ...photo, deletedAt: now, updatedAt: now } : photo))
  const live = liveAnimalPhotos(marked)
  const positions = new Map(live.map((photo, index) => [photo.id, index]))
  return marked.map((photo) =>
    positions.has(photo.id) ? { ...photo, position: positions.get(photo.id)!, updatedAt: photo.updatedAt === now ? photo.updatedAt : now } : photo,
  )
}
