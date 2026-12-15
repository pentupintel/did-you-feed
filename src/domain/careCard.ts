import type { AnimalGear } from './types'

/** Care card section order. Notes stay in Notes. Stall and gear start empty. */
export const CARE_CARD_ORDER = [
  'photo',
  'notes',
  'feeding',
  'savedFeeds',
  'stall',
  'turnout',
  'gear',
  'history',
  'otherPhotos',
] as const

export function notesBlocks(animal: { sitterNotes?: string | null; notes?: string | null }): { label: string; text: string }[] {
  const blocks: { label: string; text: string }[] = []
  if (animal.sitterNotes) blocks.push({ label: 'Sitter notes', text: animal.sitterNotes })
  if (animal.notes) blocks.push({ label: 'Other notes', text: animal.notes })
  return blocks
}

/** The stall box is only the stall field. A note that mentions a stall stays in Notes. */
export function stallField(animal: { stall?: string | null }): string {
  return animal.stall ?? ''
}

export function turnoutField(animal: { turnout?: string | null }): string {
  return animal.turnout ?? ''
}

export function gearSaveError(name: string): string | null {
  if (!name.trim()) return 'Name the sheet or blanket before saving.'
  return null
}

export function gearControls(canEdit: boolean): { add: boolean; edit: boolean; remove: boolean } {
  return canEdit
    ? { add: true, edit: true, remove: true }
    : { add: false, edit: false, remove: false }
}

export function gearSummary(row: Pick<AnimalGear, 'gearType' | 'name' | 'color' | 'whenToUse' | 'whereStored'>): string {
  const kind = row.gearType === 'blanket' ? 'Blanket' : 'Sheet'
  return [kind, row.name, row.color, row.whenToUse, row.whereStored].map((part) => part.trim()).filter(Boolean).join(' · ')
}

export interface GearDraft {
  id?: string
  gearType: 'sheet' | 'blanket'
  name: string
  color: string
  whenToUse: string
  whereStored: string
}

/** A new or edited sheet. The same id is kept when one already exists. */
export function planGearWrite(input: {
  horseId: string
  deviceId: string
  now: string
  existing: AnimalGear | null
  draft: GearDraft
}): { error: string } | { row: AnimalGear } {
  const error = gearSaveError(input.draft.name)
  if (error) return { error }
  const name = input.draft.name.trim()
  const color = input.draft.color.trim()
  const whenToUse = input.draft.whenToUse.trim()
  const whereStored = input.draft.whereStored.trim()
  if (input.existing) {
    return {
      row: {
        ...input.existing,
        gearType: input.draft.gearType,
        name,
        color,
        whenToUse,
        whereStored,
        deletedAt: null,
        updatedAt: input.now,
      },
    }
  }
  return {
    row: {
      id: input.draft.id || crypto.randomUUID(),
      horseId: input.horseId,
      gearType: input.draft.gearType,
      name,
      color,
      whenToUse,
      whereStored,
      createdAt: input.now,
      updatedAt: input.now,
      deletedAt: null,
      syncStatus: 'local',
      deviceId: input.deviceId,
    },
  }
}

/** Leaves the row in place and marks deleted_at. The record is not removed. */
export function planGearRemove(row: AnimalGear, now: string): AnimalGear {
  return { ...row, deletedAt: now, updatedAt: now }
}

export function dailyFeedingError(input: { name: string; time: string; animalIds: string[] }): string | null {
  if (!input.name.trim()) return 'Name this feeding.'
  if (!input.time.trim()) return 'Set a time.'
  if (input.animalIds.length === 0) return 'Choose who eats at this time.'
  return null
}
