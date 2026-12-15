import { FEED_PHOTO_CAP } from './feedLine'
import { canEditAnimalCare, type BarnRole } from './memberAccess'
import type { JournalNote } from './types'

export const JOURNAL_NOTE_MAX = 4000
export const NOTES_NOT_READY = "Notes aren't turned on for this barn yet."
/** Same limit as feed photos. */
export const JOURNAL_PHOTO_CAP = FEED_PHOTO_CAP
export const JOURNAL_PHOTOS_NOT_READY = "Photos on notes aren't turned on for this barn yet."

export function journalPhotoPath(barnId: string, noteId: string, photoId: string): string {
  return barnId + '/' + noteId + '/' + photoId + '.jpg'
}

/** The saved photos on a note, oldest first, never more than the cap. */
export function notePhotos(note: Pick<JournalNote, 'photos'>): string[] {
  return (note.photos ?? []).filter((path) => typeof path === 'string' && path.length > 0).slice(0, JOURNAL_PHOTO_CAP)
}

export function canAddJournalPhoto(count: number): boolean {
  return count < JOURNAL_PHOTO_CAP
}

/** A photo path must sit in this barn's folder for this note. */
export function journalPhotoPathAllowed(path: string, barnId: string, noteId: string): boolean {
  if (!path || path.includes('..') || path.startsWith('/')) return false
  return path.startsWith(barnId + '/' + noteId + '/') && path.endsWith('.jpg')
}

/** Plain words for a failed note photo upload. A missing bucket means the barn has not turned photos on yet. */
export function journalPhotoUploadMessage(reason: string, raw = ''): string {
  if (/bucket not found|bucket.*not.*exist/i.test(raw + ' ' + reason)) return JOURNAL_PHOTOS_NOT_READY
  return 'That photo did not save to the barn (' + reason + '). Try again, or remove it to save the note.'
}

function samePhotos(a: string[] | undefined, b: string[] | undefined): boolean {
  const left = a ?? []
  const right = b ?? []
  return left.length === right.length && left.every((path, index) => path === right[index])
}

function cleanPhotos(photos: string[] | undefined): { error: string } | { photos: string[] | undefined } {
  if (photos === undefined) return { photos: undefined }
  const unique = [...new Set(photos.filter((path) => typeof path === 'string' && path.length > 0))]
  if (unique.length > JOURNAL_PHOTO_CAP) return { error: 'A note holds up to ' + JOURNAL_PHOTO_CAP + ' photos.' }
  return { photos: unique }
}

/** Horses that already have a saved note. Empty animals stay off the sitter page. */
export function horsesWithNotes<T extends { id: string }>(animals: T[], notes: JournalNote[]): T[] {
  const ids = new Set(notes.filter((note) => !note.deletedAt && note.horseId).map((note) => note.horseId))
  return animals.filter((animal) => ids.has(animal.id))
}

/** A failed sitter save keeps the typed text. A missing table uses the friendly line. */
export function sitterNoteFailure(missing: boolean): { keepDraft: true; message: string } {
  return { keepDraft: true, message: missing ? NOTES_NOT_READY : 'The barn did not save that note.' }
}

export function notesForDay(notes: JournalNote[], date: string): JournalNote[] {
  return notes
    .filter((note) => !note.deletedAt && !note.horseId && note.noteDate === date)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
}

export function notesForHorse(notes: JournalNote[], horseId: string): JournalNote[] {
  return notes
    .filter((note) => !note.deletedAt && note.horseId === horseId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
}

export function canAddJournalNote(canWrite: boolean): boolean {
  return canWrite
}

export function canEditJournalNote(input: { authorId: string | null; userId: string | null }): boolean {
  return Boolean(input.userId && input.authorId && input.userId === input.authorId)
}

export function journalChangeAllowed(input: {
  prior: JournalNote | null
  next: JournalNote
  userId: string | null
  role: BarnRole
  coOwner?: boolean | null
  canWrite: boolean
}): boolean {
  if (!input.prior) {
    return canAddJournalNote(input.canWrite) && input.next.authorId === input.userId && !input.next.deletedAt
  }
  const rewrote =
    input.next.body !== input.prior.body ||
    input.next.noteDate !== input.prior.noteDate ||
    input.next.horseId !== input.prior.horseId ||
    input.next.authorId !== input.prior.authorId ||
    !samePhotos(input.next.photos, input.prior.photos)
  if (rewrote) return canEditJournalNote({ authorId: input.prior.authorId, userId: input.userId })
  if (input.next.deletedAt && !input.prior.deletedAt) {
    return canDeleteJournalNote({ role: input.role, coOwner: input.coOwner })
  }
  return canEditJournalNote({ authorId: input.prior.authorId, userId: input.userId })
}

/** Owners and co-owners only. A helper or sitter cannot remove a note, even their own. */
export function canDeleteJournalNote(input: { role: BarnRole; coOwner?: boolean | null }): boolean {
  return canEditAnimalCare(input.role, input.coOwner)
}

function cleanBody(body: string): { error: string } | { body: string } {
  const text = body.trim()
  if (!text) return { error: 'Write the note before saving.' }
  if (text.length > JOURNAL_NOTE_MAX) return { error: 'That note is too long.' }
  return { body: text }
}

export function planJournalAdd(input: {
  id?: string
  horseId: string | null
  noteDate: string
  body: string
  authorId: string | null
  authorName: string
  deviceId: string
  now: string
  canWrite: boolean
  photos?: string[]
}): { error: string } | { row: JournalNote } {
  if (!canAddJournalNote(input.canWrite)) return { error: 'You cannot add a note in this barn.' }
  if (!input.authorId) return { error: 'Sign in before adding a note.' }
  const body = cleanBody(input.body)
  if ('error' in body) return body
  const photos = cleanPhotos(input.photos)
  if ('error' in photos) return photos
  const now = input.now
  return {
    row: {
      id: input.id || crypto.randomUUID(),
      horseId: input.horseId,
      noteDate: input.noteDate,
      body: body.body,
      authorId: input.authorId,
      authorName: input.authorName.trim() || 'Someone',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncStatus: 'local',
      deviceId: input.deviceId,
      ...(photos.photos && photos.photos.length > 0 ? { photos: photos.photos } : {}),
    },
  }
}

export function planJournalEdit(input: {
  existing: JournalNote
  body: string
  userId: string | null
  now: string
  /** Leave out to keep the photos as they are. */
  photos?: string[]
}): { error: string } | { row: JournalNote } {
  if (!canEditJournalNote({ authorId: input.existing.authorId, userId: input.userId })) {
    return { error: 'You can only change your own note.' }
  }
  const body = cleanBody(input.body)
  if ('error' in body) return body
  const photos = cleanPhotos(input.photos)
  if ('error' in photos) return photos
  return {
    row: {
      ...input.existing,
      body: body.body,
      updatedAt: input.now,
      deletedAt: null,
      ...(photos.photos !== undefined ? { photos: photos.photos } : {}),
    },
  }
}

export function planJournalRemove(input: {
  existing: JournalNote
  userId: string | null
  role: BarnRole
  coOwner?: boolean | null
  now: string
}): { error: string } | { row: JournalNote } {
  if (!canDeleteJournalNote({ role: input.role, coOwner: input.coOwner })) {
    return { error: 'Only the owner can remove a note.' }
  }
  return { row: { ...input.existing, deletedAt: input.now, updatedAt: input.now } }
}
