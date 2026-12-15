import type { FeedLine } from './types'

/** The only cap. Change this number to allow more lines on a horse. */
export const FEED_LINE_CAP = 15
/** Blank rows shown before anyone taps "Add another line". */
export const FEED_LINE_STARTER = 5
export const FEED_PHOTO_CAP = 3
export const FEED_PHOTO_SLOTS = ['Scoop or bin', 'Front of bag', 'Back of bag'] as const
export const FEED_PHOTO_SHORT = ['Scoop', 'Front', 'Back'] as const

export interface FeedDraftPhoto {
  dataUrl: string | null
  path: string | null
}

export interface FeedDraft {
  id: string
  text: string
  photos: [FeedDraftPhoto | null, FeedDraftPhoto | null, FeedDraftPhoto | null]
  name?: string
  amount?: string
  kind?: '' | 'feed' | 'hay' | 'supplement' | 'medication'
  /** Empty means this item is not on a feeding time yet. */
  taskIds?: string[] | null
}

export function emptyFeedDraft(): FeedDraft {
  return { id: crypto.randomUUID(), text: '', photos: [null, null, null] }
}

export function canAddFeedLine(count: number): boolean {
  return count < FEED_LINE_CAP
}

/** A long line needs the full width, with the photos on the next row. */
export function feedLineStacks(text: string): boolean {
  return text.trim().length > 28 || text.includes('\n')
}

/** Saved lines, then blank rows up to the starter count. Never more than the cap. */
export function starterFeedDrafts(lines: FeedLine[]): FeedDraft[] {
  const live = lines
    .filter((line) => !line.deletedAt && line.text.trim())
    .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt))
  const drafts = live.slice(0, FEED_LINE_CAP).map(draftFromLine)
  while (drafts.length < FEED_LINE_STARTER && drafts.length < FEED_LINE_CAP) drafts.push(emptyFeedDraft())
  return drafts
}

export function draftFromLine(line: FeedLine): FeedDraft {
  const photos: FeedDraft['photos'] = [null, null, null]
  for (const photo of line.photos) {
    if (photo.slot < 0 || photo.slot >= FEED_PHOTO_CAP) continue
    photos[photo.slot] = { dataUrl: photo.dataUrl, path: photo.path }
  }
  return { id: line.id, text: line.text, photos }
}

/**
 * Blank rows are dropped. A saved row whose text was cleared is soft-deleted.
 * Positions follow the order on the screen, skipping blanks.
 */
export function planFeedSaves(input: {
  horseId: string
  deviceId: string
  now: string
  existing: FeedLine[]
  drafts: FeedDraft[]
}): FeedLine[] {
  const kept = input.drafts.filter((draft) => draft.text.trim()).slice(0, FEED_LINE_CAP)
  const rows: FeedLine[] = kept.map((draft, index) => {
    const prior = input.existing.find((line) => line.id === draft.id)
    return {
      id: draft.id,
      horseId: input.horseId,
      position: index,
      text: draft.text.trim(),
      photos: draft.photos.flatMap((photo, slot) =>
        photo && (photo.dataUrl || photo.path) ? [{ slot, dataUrl: photo.dataUrl, path: photo.path }] : [],
      ),
      createdAt: prior?.createdAt ?? input.now,
      updatedAt: input.now,
      deletedAt: null,
      syncStatus: 'local' as const,
      deviceId: prior?.deviceId ?? input.deviceId,
    }
  })
  const keptIds = new Set(rows.map((row) => row.id))
  for (const prior of input.existing) {
    if (prior.deletedAt || prior.horseId !== input.horseId || keptIds.has(prior.id)) continue
    rows.push({ ...prior, deletedAt: input.now, updatedAt: input.now, syncStatus: 'local' })
  }
  return rows
}
