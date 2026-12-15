import { useEffect, useState } from 'react'
import {
  addAnimalPhoto,
  canAddAnimalPhoto,
  liveAnimalPhotos,
  makeProfilePhoto,
  removeAnimalPhoto,
  ANIMAL_PHOTO_CAP,
  withProfilePath,
  type AnimalGalleryPhoto,
} from '../domain/animalGallery'
import { shareGalleryPhoto } from '../data/animalPhoto'
import { loadAnimalGallery, openAnimalPhoto, pullAnimalGallery, rememberAnimalPhotos, syncProfilePicture } from '../data/animalGallery'
import { newId } from '../data/db'
import type { Horse } from '../domain/types'
import { useBarn } from '../state/BarnContext'
import { BackButton, Sheet } from './chrome'

export function AnimalGallery({
  animal,
  canWrite,
  part = 'all',
  canChangeProfile = true,
}: {
  animal: Horse
  canWrite: boolean
  part?: 'all' | 'profile' | 'extras'
  canChangeProfile?: boolean
}) {
  const { snap } = useBarn()
  const [photos, setPhotos] = useState<AnimalGalleryPhoto[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [openId, setOpenId] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let gone = false
    void (async () => {
      const local = await loadAnimalGallery(animal)
      if (!gone) setPhotos(local)
      const remote = await pullAnimalGallery(animal.id)
      if (!gone && remote) setPhotos(remote)
    })()
    return () => {
      gone = true
    }
  }, [animal])

  useEffect(() => {
    let gone = false
    void (async () => {
      const next: Record<string, string> = {}
      for (const photo of liveAnimalPhotos(photos)) {
        const url = await openAnimalPhoto(photo)
        if (url) next[photo.id] = url
      }
      if (!gone) setUrls(next)
    })()
    return () => {
      gone = true
    }
  }, [photos])

  const live = liveAnimalPhotos(photos)
  const profile = live[0] ?? null
  const extras = live.slice(1)
  const open = live.find((photo) => photo.id === openId) ?? null
  const barnId = snap?.settings.barnId || photos.find((photo) => photo.barnId)?.barnId || ''

  async function apply(next: AnimalGalleryPhoto[]) {
    const linked = withProfilePath(next, animal.photoPath ?? null)
    setPhotos(linked)
    await rememberAnimalPhotos(linked)
    await syncProfilePicture(animal, linked)
  }

  async function addFile(file: File) {
    if (!canAddAnimalPhoto(photos) || busy) return
    setBusy(true)
    setError('')
    try {
      const dataUrl = await readFile(file)
      const id = newId()
      const now = new Date().toISOString()
      let stored = dataUrl
      let path: string | null = null
      const shared = await shareGalleryPhoto(animal.id, id, dataUrl)
      stored = shared.dataUrl
      path = shared.photoPath
      if (shared.error) setError(shared.error)
      const row: AnimalGalleryPhoto = {
        id,
        animalId: animal.id,
        barnId,
        path,
        dataUrl: stored,
        position: live.length,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      }
      const { photos: next, added } = addAnimalPhoto(photos, row)
      if (!added) {
        setError(`This animal already has ${ANIMAL_PHOTO_CAP} photos.`)
        return
      }
      await apply(next)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not add that photo.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="animal-gallery">
      {part === 'extras' ? null : <h2 className="block-label">Photo</h2>}
      {part === 'extras' ? null : profile ? (
        <button
          type="button"
          className="gallery-hero"
          onClick={() => {
            setConfirmRemove(false)
            setOpenId(profile.id)
          }}
        >
          {urls[profile.id] ? <img src={urls[profile.id]} alt="" /> : <span className="gallery-wait">Photo</span>}
        </button>
      ) : (
        <p className="hint">No photo yet. The first one becomes the profile picture.</p>
      )}
      {part === 'profile' || extras.length === 0 ? null : (
        <div className="gallery-row">
          {extras.map((photo) => (
            <button
              type="button"
              key={photo.id}
              className="gallery-thumb"
              onClick={() => {
                setConfirmRemove(false)
                setOpenId(photo.id)
              }}
            >
              {urls[photo.id] ? <img src={urls[photo.id]} alt="" /> : <span>Photo</span>}
            </button>
          ))}
        </div>
      )}
      {part === 'profile' || !(canWrite && canAddAnimalPhoto(photos)) ? null : (
        <label className="btn-clay slim photo-add">
          {busy ? 'Adding…' : 'Add photo'}
          <input
            type="file"
            accept="image/*"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void addFile(file)
            }}
          />
        </label>
      )}
      {error ? <p className="hint warn">{error}</p> : null}
      {open ? (
        <Sheet
          title="Photo"
          onClose={() => {
            setConfirmRemove(false)
            setOpenId(null)
          }}
        >
          {urls[open.id] ? <img className="gallery-full" src={urls[open.id]} alt="" /> : null}
          <div className="gallery-actions">
            {canWrite && canChangeProfile && !confirmRemove ? (
              <button
                type="button"
                className="btn-clay"
                onClick={() => {
                  void apply(makeProfilePhoto(photos, open.id, new Date().toISOString()))
                  setConfirmRemove(false)
                  setOpenId(null)
                }}
              >
                Make profile photo
              </button>
            ) : null}
            {canWrite ? (
              confirmRemove ? (
                <>
                  <BackButton label="Back" onClick={() => setConfirmRemove(false)} />
                  <p className="hint warn">Remove this photo? It stays off the profile.</p>
                  <button
                    type="button"
                    className="btn-red"
                    onClick={() => {
                      void apply(removeAnimalPhoto(photos, open.id, new Date().toISOString()))
                      setConfirmRemove(false)
                      setOpenId(null)
                    }}
                  >
                    Remove photo
                  </button>
                </>
              ) : (
                <button type="button" className="btn-quiet" onClick={() => setConfirmRemove(true)}>
                  Remove photo
                </button>
              )
            ) : null}
          </div>
        </Sheet>
      ) : null}
    </div>
  )
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Could not read the photo'))
    reader.readAsDataURL(file)
  })
}
