import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FEED_PHOTO_CAP } from './feedLine'
import {
  JOURNAL_PHOTOS_NOT_READY,
  JOURNAL_PHOTO_CAP,
  canAddJournalNote,
  canAddJournalPhoto,
  journalChangeAllowed,
  journalPhotoPath,
  journalPhotoPathAllowed,
  journalPhotoUploadMessage,
  notePhotos,
  planJournalAdd,
  planJournalEdit,
  planJournalRemove,
} from './journalNotes'
import { canEditBarnContent } from './memberAccess'
import type { JournalNote } from './types'

const now = '2026-12-14T15:00:00.000Z'
const barn = '11111111-1111-4111-8111-111111111111'
const noteId = '22222222-2222-4222-8222-222222222222'
const p = (n: number) => journalPhotoPath(barn, noteId, 'photo-' + n)

function add(photos?: string[], authorId = 'helper-1') {
  return planJournalAdd({
    id: noteId,
    horseId: null,
    noteDate: '2026-12-14',
    body: 'Gate latch is loose',
    authorId,
    authorName: 'Jordan',
    deviceId: 'phone',
    now,
    canWrite: true,
    photos,
  })
}

function saved(photos?: string[]): JournalNote {
  const planned = add(photos)
  if ('error' in planned) throw new Error(planned.error)
  return planned.row
}

describe('photos on notes', () => {
  it('holds up to three photos, the same as feed photos', () => {
    expect(JOURNAL_PHOTO_CAP).toBe(FEED_PHOTO_CAP)
    expect(JOURNAL_PHOTO_CAP).toBe(3)
    expect(canAddJournalPhoto(2)).toBe(true)
    expect(canAddJournalPhoto(3)).toBe(false)
    expect(saved([p(1), p(2), p(3)]).photos).toEqual([p(1), p(2), p(3)])
    expect(add([p(1), p(2), p(3), p(4)])).toEqual({ error: 'A note holds up to 3 photos.' })
  })

  it('keeps an old-style row without photos, and drops repeats', () => {
    const plain = saved()
    expect('photos' in plain).toBe(false)
    expect(notePhotos(plain)).toEqual([])
    expect(saved([p(1), p(1)]).photos).toEqual([p(1)])
  })

  it('stores each photo under barn / note / photo id', () => {
    expect(p(1)).toBe(barn + '/' + noteId + '/photo-1.jpg')
    expect(journalPhotoPathAllowed(p(1), barn, noteId)).toBe(true)
    expect(journalPhotoPathAllowed('other-barn/' + noteId + '/x.jpg', barn, noteId)).toBe(false)
    expect(journalPhotoPathAllowed(barn + '/' + noteId + '/../x.jpg', barn, noteId)).toBe(false)
  })

  it('lets owners, helpers and sitters add a note with photos', () => {
    for (const role of ['owner', 'helper', 'sitter'] as const) {
      expect(canAddJournalNote(canEditBarnContent(role))).toBe(true)
    }
    const helperNote = saved([p(1)])
    expect(
      journalChangeAllowed({ prior: null, next: helperNote, userId: 'helper-1', role: 'helper', canWrite: true }),
    ).toBe(true)
    expect(
      journalChangeAllowed({ prior: null, next: helperNote, userId: 'helper-1', role: 'sitter', canWrite: true }),
    ).toBe(true)
  })

  it('the author changes their own photos; nobody else does', () => {
    const prior = saved([p(1)])
    const edited = planJournalEdit({ existing: prior, body: prior.body, userId: 'helper-1', now, photos: [p(1), p(2)] })
    if ('error' in edited) throw new Error(edited.error)
    expect(edited.row.photos).toEqual([p(1), p(2)])
    expect(journalChangeAllowed({ prior, next: edited.row, userId: 'helper-1', role: 'helper', canWrite: true })).toBe(true)
    expect(journalChangeAllowed({ prior, next: edited.row, userId: 'helper-2', role: 'helper', canWrite: true })).toBe(false)
    expect(journalChangeAllowed({ prior, next: edited.row, userId: 'owner-1', role: 'owner', canWrite: true })).toBe(false)
    expect(planJournalEdit({ existing: prior, body: 'x', userId: 'helper-2', now, photos: [] })).toEqual({
      error: 'You can only change your own note.',
    })
    const kept = planJournalEdit({ existing: prior, body: 'New words', userId: 'helper-1', now })
    if ('error' in kept) throw new Error(kept.error)
    expect(kept.row.photos).toEqual([p(1)])
  })

  it('only owners and co-owners remove a note with photos, as a soft delete', () => {
    const prior = saved([p(1), p(2)])
    expect(planJournalRemove({ existing: prior, userId: 'helper-1', role: 'helper', now })).toEqual({
      error: 'Only the owner can remove a note.',
    })
    const removed = planJournalRemove({ existing: prior, userId: 'co-1', role: 'helper', coOwner: true, now })
    if ('error' in removed) throw new Error(removed.error)
    expect(removed.row.deletedAt).toBe(now)
    expect(removed.row.photos).toEqual([p(1), p(2)])
    expect(journalChangeAllowed({ prior, next: removed.row, userId: 'owner-1', role: 'owner', canWrite: true })).toBe(true)
    expect(
      journalChangeAllowed({ prior, next: { ...removed.row, photos: [] }, userId: 'owner-1', role: 'owner', canWrite: true }),
    ).toBe(false)
  })

  it('says plainly when the barn has not turned photos on yet', () => {
    expect(journalPhotoUploadMessage('upload failed', 'Bucket not found')).toBe(JOURNAL_PHOTOS_NOT_READY)
    expect(journalPhotoUploadMessage('too large')).toMatch(/did not save to the barn \(too large\)/)
  })
})

describe('note photo storage and screens', () => {
  const migration = readFileSync('supabase/migrations/20261214120000_journal_note_photos.sql', 'utf8')
  const data = readFileSync('src/data/journalPhoto.ts', 'utf8')
  const ui = readFileSync('src/ui/JournalNotes.tsx', 'utf8')
  const remote = readFileSync('src/data/remote.ts', 'utf8')

  it('keeps the bucket private to the barn, with add and read but no overwrite or delete', () => {
    expect(migration).toMatch(/values \('journal-photos', 'journal-photos', false, 5242880, array\['image\/jpeg'\]\)/)
    expect(migration).toMatch(/journal_photos_select[\s\S]*feed_photo_member\(\(storage\.foldername\(name\)\)\[1\]\)/)
    expect(migration).toMatch(/journal_photos_insert[\s\S]*feed_photo_write_allowed\(\(storage\.foldername\(name\)\)\[1\]\)/)
    expect(migration).not.toMatch(/create policy journal_photos_(update|delete)/)
    expect(migration).toMatch(/check \(coalesce\(cardinality\(photos\), 0\) <= 3\)/)
    expect(migration).toMatch(/new\.photos is not distinct from old\.photos/)
    expect(migration).not.toMatch(/alter table storage\.objects/i)
    expect(data).toMatch(/const BUCKET = 'journal-photos'/)
    expect(data).toMatch(/upsert: false/)
    expect(data).toMatch(/resizePhoto\(dataUrl\)/)
  })

  it('compresses on the phone, shows thumbnails, and opens full size with Back', () => {
    expect(ui).toMatch(/prepareJournalPhoto\(String\(reader\.result\)\)/)
    expect(ui).toMatch(/<PhotoViewer src=\{src\}/)
    expect(ui).toMatch(/className="note-shots"/)
    expect(ui).not.toMatch(/family/i)
  })

  it('syncs the photo list, and still saves wording before the photos column exists', () => {
    expect(remote).toMatch(/\.\.\.\(row\.photos !== undefined \? \{ photos: row\.photos \} : \{\}\)/)
    expect(remote).toMatch(/missingPhotosColumn\(error\)/)
    expect(remote).toMatch(/Array\.isArray\(row\.photos\) \? \{ photos: row\.photos\.map\(String\) \}/)
  })
})
