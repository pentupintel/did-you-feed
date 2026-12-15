import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { animalGalleryPath } from '../data/animalPhoto'
import { canEditBarnContent } from './memberAccess'
import {
  addAnimalPhoto,
  canAddAnimalPhoto,
  gallerySeedFromProfile,
  makeProfilePhoto,
  profileFromGallery,
  removeAnimalPhoto,
  withProfilePath,
  type AnimalGalleryPhoto,
} from './animalGallery'

function photo(partial: Partial<AnimalGalleryPhoto> & { id: string }): AnimalGalleryPhoto {
  return {
    animalId: 'charlie',
    barnId: 'barn',
    path: partial.path === undefined ? `barn/charlie/${partial.id}.jpg` : partial.path,
    dataUrl: null,
    position: 0,
    deletedAt: null,
    createdAt: '2026-12-07T12:00:00.000Z',
    updatedAt: '2026-12-07T12:00:00.000Z',
    ...partial,
  }
}

describe('animal photo gallery', () => {
  it('keeps the current profile picture as photo 1', () => {
    const seed = gallerySeedFromProfile({
      animalId: 'charlie',
      barnId: 'barn',
      photoPath: 'barn/charlie.jpg',
      photoDataUrl: 'data:image/jpeg;base64,abc',
      now: '2026-12-07T12:00:00.000Z',
    })
    expect(seed?.position).toBe(0)
    expect(profileFromGallery(seed ? [seed] : [])).toEqual({
      photoPath: 'barn/charlie.jpg',
      photoDataUrl: 'data:image/jpeg;base64,abc',
    })
  })

  it('holds up to six live photos and lets a removed one free a slot', () => {
    let photos: AnimalGalleryPhoto[] = []
    for (let index = 0; index < 6; index += 1) {
      const added = addAnimalPhoto(photos, photo({ id: `p${index}` }))
      expect(added.added).toBe(true)
      photos = added.photos
    }
    expect(addAnimalPhoto(photos, photo({ id: 'extra' })).added).toBe(false)
    expect(canAddAnimalPhoto(photos)).toBe(false)
    expect(profileFromGallery(photos).photoPath).toBe('barn/charlie/p0.jpg')
    const removed = removeAnimalPhoto(photos, 'p0', '2026-12-07T13:00:00.000Z')
    expect(removed.find((row) => row.id === 'p0')?.deletedAt).toBe('2026-12-07T13:00:00.000Z')
    expect(canAddAnimalPhoto(removed)).toBe(true)
    expect(profileFromGallery(removed).photoPath).toBe('barn/charlie/p1.jpg')
  })

  it('makes another photo the profile picture', () => {
    const photos = [
      photo({ id: 'a', position: 0, path: 'barn/charlie.jpg' }),
      photo({ id: 'b', position: 1, path: 'barn/charlie/b.jpg' }),
    ]
    const next = makeProfilePhoto(photos, 'b', '2026-12-07T13:00:00.000Z')
    expect(profileFromGallery(next)).toEqual({ photoPath: 'barn/charlie/b.jpg', photoDataUrl: null })
    expect(next.find((row) => row.id === 'a')?.position).toBe(1)
    expect(next.find((row) => row.id === 'b')?.position).toBe(0)
  })

  it('clears the profile picture when the last photo is removed', () => {
    const photos = [photo({ id: 'a', path: 'barn/charlie.jpg' })]
    expect(profileFromGallery(removeAnimalPhoto(photos, 'a', '2026-12-07T13:00:00.000Z'))).toEqual({
      photoPath: null,
      photoDataUrl: null,
    })
  })

  it('copies the existing profile path onto a photo that has not been uploaded yet', () => {
    const bare = [photo({ id: 'a', path: null })]
    expect(withProfilePath(bare, 'barn/charlie.jpg')[0]?.path).toBe('barn/charlie.jpg')
    const filed = [photo({ id: 'a', path: 'barn/charlie/a.jpg' })]
    expect(withProfilePath(filed, 'barn/charlie.jpg')).toBe(filed)
  })

  it('stores extras in the same barn folder and backfills photo 1 without a new bucket', () => {
    expect(animalGalleryPath('33aedf72-7404-4ed2-93f6-0a84a034d0dd', 'charlie', 'photo-2')).toBe(
      '33aedf72-7404-4ed2-93f6-0a84a034d0dd/charlie/photo-2.jpg',
    )
    const sql = readFileSync(new URL('../../supabase/migrations/20261207120000_animal_gallery.sql', import.meta.url), 'utf8')
    expect(sql).toContain('a.photo_path, 0')
    expect(sql).toContain('revoke delete on table public.animal_photos')
    expect(sql).not.toContain('insert into storage.buckets')
    expect(sql).not.toContain('create policy animal_photos_insert on storage.objects')
    const screen = readFileSync(new URL('../ui/AnimalGallery.tsx', import.meta.url), 'utf8')
    expect(screen).toContain('Make profile photo')
    expect(screen).toContain('Remove photo')
    expect(screen).toContain('Remove this photo?')
    expect(screen).toContain('<BackButton')
    expect(screen).toContain('<Sheet')
    const horses = readFileSync(new URL('../screens/Horses.tsx', import.meta.url), 'utf8')
    expect(horses).toContain('<AnimalGallery animal={existing} canWrite={canWrite} />')
    expect(horses).toContain('photoPath = existing?.photoPath')
    expect(canEditBarnContent('sitter')).toBe(true)
    expect(canEditBarnContent('helper')).toBe(true)
  })
})
