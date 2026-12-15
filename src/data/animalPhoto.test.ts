import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { animalPhotoPath, mergeAnimalPhoto, needsSharedPhoto, photoColumnMissing, photoFailureReason, photoFailureSentence, photoStorageUnavailable, shrinkJpegPlan, uploadPreparedPhoto, vetColumnMissing, vetTelHref, type PhotoUploadClient } from './animalPhoto'

describe('shared animal photos', () => {
  it('stores each photo under the barn and the animal', () => {
    expect(animalPhotoPath('barn-1', 'charlie')).toBe('barn-1/charlie.jpg')
  })

  it('uploads a local photo once, and not again after it has a shared path', () => {
    expect(needsSharedPhoto({ photoDataUrl: 'data:image/jpeg;base64,abc', photoPath: null, deletedAt: null })).toBe(true)
    expect(needsSharedPhoto({ photoDataUrl: 'data:image/jpeg;base64,abc', photoPath: 'barn-1/charlie.jpg', deletedAt: null })).toBe(false)
    expect(needsSharedPhoto({ photoDataUrl: null, photoPath: null, deletedAt: null })).toBe(false)
    expect(needsSharedPhoto({ photoDataUrl: 'data:image/jpeg;base64,abc', photoPath: null, deletedAt: '2026-12-02T00:00:00.000Z' })).toBe(false)
  })

  it('names a refused upload, a huge file, and a bad type differently', () => {
    expect(photoFailureReason({ message: 'new row violates row-level security policy', status: 403 })).toBe(
      'upload refused (403: new row violates row-level security policy)',
    )
    expect(
      photoFailureReason({
        message: 'new row violates row-level security policy',
        status: 400,
        statusCode: 403,
      }),
    ).toBe('upload refused (403: new row violates row-level security policy)')
    expect(photoFailureReason({ message: 'jwt' })).toBe('sign-in problem (: jwt)')
    expect(photoFailureReason({ message: 'jwt' })).not.toContain('upload refused')
    expect(photoFailureSentence(photoFailureReason({ message: 'jwt' }))).toMatch(/It is still on this phone\.$/)
    expect(photoFailureReason({ message: 'The object exceeded the maximum allowed size', statusCode: 413 })).toBe('too large')
    expect(photoFailureReason({ message: 'mime type image/heic is not supported', statusCode: 415 })).toBe('unsupported type')
    expect(photoFailureReason({ message: 'Could not prepare the photo' })).toBe('could not prepare')
    expect(shrinkJpegPlan(500_000, 1600, 0.82)).toBeNull()
    expect(shrinkJpegPlan(2_000_000, 1600, 0.82)).toEqual({ edge: 1600, quality: 0.7 })
    expect(animalPhotoPath('33aedf72-7404-4ed2-93f6-0a84a034d0dd', 'charlie')).toBe(
      '33aedf72-7404-4ed2-93f6-0a84a034d0dd/charlie.jpg',
    )
    const uploadSql = readFileSync(
      new URL('../../supabase/migrations/20261203070000_animal_photo_upload.sql', import.meta.url),
      'utf8',
    )
    expect(uploadSql.indexOf('create or replace function public.animal_photo_allowed')).toBeLessThan(
      uploadSql.indexOf('create policy animal_photos_insert'),
    )
    expect(uploadSql).toContain('file_size_limit = 5242880')
    expect(uploadSql).toContain('allowed_mime_types = null')
  })

  it('treats a missing bucket or a refused upload as something to skip quietly', () => {
    expect(photoStorageUnavailable({ message: 'Bucket not found', statusCode: 404 })).toBe(true)
    expect(photoStorageUnavailable({ message: 'new row violates row-level security policy', status: 403 })).toBe(true)
    expect(photoStorageUnavailable({ message: 'Failed to fetch' })).toBe(false)
    expect(photoStorageUnavailable(null)).toBe(false)
  })

  it('keeps a phone photo when the server row has no picture', () => {
    expect(
      mergeAnimalPhoto(
        { photoDataUrl: 'data:image/jpeg;base64,abc', photoPath: null },
        { photoPath: null },
      ),
    ).toEqual({ photoDataUrl: 'data:image/jpeg;base64,abc', photoPath: null })
    expect(
      mergeAnimalPhoto(
        { photoDataUrl: 'data:image/jpeg;base64,abc', photoPath: 'barn/charlie.jpg' },
        { photoPath: '' },
      ).photoPath,
    ).toBe('barn/charlie.jpg')
    expect(
      mergeAnimalPhoto({ photoDataUrl: 'data:image/jpeg;base64,abc', photoPath: null }, { photoPath: 'barn/charlie.jpg' }),
    ).toEqual({ photoDataUrl: 'data:image/jpeg;base64,abc', photoPath: 'barn/charlie.jpg' })
  })

  it('notices when the photo column has not been added yet', () => {
    expect(photoColumnMissing("Could not find the 'photo_path' column of 'animals' in the schema cache")).toBe(true)
    expect(photoColumnMissing('Could not save to the barn.')).toBe(false)
  })

  it('keeps a vet phone tappable and skips the columns until Caroline adds them', () => {
    expect(vetTelHref(' (555) 010-2199 ')).toBe('tel:5550102199')
    expect(vetTelHref('+1 555 010 2199')).toBe('tel:+15550102199')
    expect(vetTelHref('   ')).toBeNull()
    expect(vetColumnMissing("Could not find the 'vet_name' column of 'animals' in the schema cache")).toBe(true)
    expect(vetColumnMissing("Could not find the 'farrier_phone' column of 'animals' in the schema cache")).toBe(true)
    expect(vetColumnMissing("Could not find the 'dentist_name' column of 'animals' in the schema cache")).toBe(true)
    expect(vetColumnMissing('permission denied')).toBe(false)
    const sql = readFileSync(
      new URL('../../supabase/migrations/20261203050000_animal_contacts.sql', import.meta.url),
      'utf8',
    ).toLowerCase()
    for (const column of ['vet_name', 'vet_phone', 'farrier_name', 'farrier_phone', 'dentist_name', 'dentist_phone']) {
      expect(sql).toContain(`add column if not exists ${column} text`)
    }
    expect(sql).not.toContain('not null')
    expect(sql).not.toContain('revoke')
  })

  it('uploads under the server barn id and refreshes a missing or expiring sign-in', async () => {
    const now = 1_700_000_000
    const bytes = new Blob([new Uint8Array(32)])
    const refreshed: string[] = []
    const paths: string[] = []
    let saved = ''
    const client = fakePhotoClient({
      now,
      settingsBarnId: 'phone-barn',
      animalBarnId: '0383f1ca-3395-4976-a243-20a755c471db',
      session: { accessToken: 'soon', expiresAt: now + 30 },
      onRefresh: () => refreshed.push('refresh'),
      onUpload: (path) => {
        paths.push(path)
        return { error: null }
      },
      onCorrect: (barnId) => {
        saved = barnId
      },
    })
    const uploaded = await uploadPreparedPhoto(client, 'ae0ced4e-a87c-4349-8157-386ace22b8a7', bytes)
    expect(uploaded.ok).toBe(true)
    if (uploaded.ok) expect(uploaded.path).toBe('0383f1ca-3395-4976-a243-20a755c471db/ae0ced4e-a87c-4349-8157-386ace22b8a7.jpg')
    expect(paths).toEqual(['0383f1ca-3395-4976-a243-20a755c471db/ae0ced4e-a87c-4349-8157-386ace22b8a7.jpg'])
    expect(saved).toBe('0383f1ca-3395-4976-a243-20a755c471db')
    expect(refreshed).toEqual(['refresh'])

    const missing = fakePhotoClient({
      now,
      settingsBarnId: '0383f1ca-3395-4976-a243-20a755c471db',
      animalBarnId: '0383f1ca-3395-4976-a243-20a755c471db',
      session: { accessToken: null, expiresAt: null },
      onRefresh: () => refreshed.push('missing'),
      onUpload: () => ({ error: null }),
      onCorrect: () => undefined,
    })
    await uploadPreparedPhoto(missing, 'ae0ced4e-a87c-4349-8157-386ace22b8a7', bytes)
    expect(refreshed).toContain('missing')
  })

  it('retries once after correcting the barn id when storage refuses', async () => {
    const paths: string[] = []
    const client = fakePhotoClient({
      now: 1_700_000_000,
      settingsBarnId: 'phone-barn',
      animalBarnId: '0383f1ca-3395-4976-a243-20a755c471db',
      session: { accessToken: 'fresh', expiresAt: 1_700_000_000 + 3600 },
      onRefresh: () => undefined,
      onUpload: (path) => {
        paths.push(path)
        if (paths.length === 1) return { error: { status: 403, message: 'new row violates row-level security policy' } }
        return { error: null }
      },
      onCorrect: () => undefined,
    })
    const uploaded = await uploadPreparedPhoto(client, 'charlie', new Blob([new Uint8Array(8)]))
    expect(uploaded.ok).toBe(true)
    expect(paths).toHaveLength(2)
    expect(paths[0]).toBe(paths[1])
  })
})

function fakePhotoClient(input: {
  now: number
  settingsBarnId: string
  animalBarnId: string
  session: { accessToken: string | null; expiresAt: number | null }
  onRefresh: () => void
  onUpload: (path: string) => { error: { status?: number; statusCode?: number; message?: string } | null }
  onCorrect: (barnId: string) => void
}): PhotoUploadClient {
  return {
    async getUser() {
      return { userId: 'a4c8c225-8d20-4239-8372-5c76e27005e1', error: false }
    },
    async refreshSession() {
      input.onRefresh()
      return { userId: 'a4c8c225-8d20-4239-8372-5c76e27005e1', accessToken: 'refreshed', expiresAt: input.now + 3600, error: false }
    },
    async getSession() {
      return input.session
    },
    async animalBarnId() {
      return input.animalBarnId
    },
    async memberBarnId() {
      return input.animalBarnId
    },
    async ownedBarnId() {
      return input.animalBarnId
    },
    async canUseBarn() {
      return true
    },
    async settingsBarnId() {
      return input.settingsBarnId
    },
    async correctSettingsBarnId(barnId) {
      input.onCorrect(barnId)
    },
    async upload(path) {
      return input.onUpload(path)
    },
    nowSec: () => input.now,
  }
}
