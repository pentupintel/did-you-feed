import type { OpenItem } from './schedule'
import { animalType, type Horse, type Pasture } from './types'
import { canEditAnimalCare, type BarnRole } from './memberAccess'

export const NO_PASTURE_LABEL = 'No pasture'
export const WHOLE_BARN_LABEL = 'Whole barn'
export const PASTURE_NAME_MAX = 40

/** Pastures are a plain list kept by the owner or a co-owner. */
export function canManagePastures(role: BarnRole, coOwner?: boolean | null): boolean {
  return canEditAnimalCare(role, coOwner)
}

export function livePastures(pastures: Pasture[] | undefined): Pasture[] {
  return (pastures ?? [])
    .filter((row) => !row.deletedAt)
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

/** An animal whose pasture was removed counts as having none. */
export function pastureOf(animal: Pick<Horse, 'pastureId'>, pastures: Pasture[]): Pasture | null {
  if (!animal.pastureId) return null
  return pastures.find((row) => row.id === animal.pastureId && !row.deletedAt) ?? null
}

export type PastureFilter = 'all' | 'none' | string

export interface PastureGroup<T> {
  /** pasture id, 'none' for no pasture, or 'barn' for whole-barn chores */
  key: string
  label: string
  rows: T[]
}

/** Animals under pasture headings. Pastures with nobody in them are left out. "No pasture" goes last. */
export function groupAnimals(animals: Horse[], pastures: Pasture[]): PastureGroup<Horse>[] {
  const live = livePastures(pastures)
  const groups: PastureGroup<Horse>[] = live.map((row) => ({ key: row.id, label: row.name, rows: [] }))
  const none: PastureGroup<Horse> = { key: 'none', label: NO_PASTURE_LABEL, rows: [] }
  for (const animal of animals) {
    const own = pastureOf(animal, live)
    const target = own ? groups.find((group) => group.key === own.id) : null
    ;(target ?? none).rows.push(animal)
  }
  return [...groups, none].filter((group) => group.rows.length > 0)
}

export function filterGroups<T>(groups: PastureGroup<T>[], filter: PastureFilter): PastureGroup<T>[] {
  if (filter === 'all') return groups
  return groups.filter((group) => group.key === filter)
}

/**
 * Today's chores under pasture headings. A chore for animals in two pastures shows under both.
 * Whole-barn chores (no named animals) go first. Chores for animals with no pasture go under "No pasture".
 */
export function groupChores(items: OpenItem[], animals: Horse[], pastures: Pasture[]): PastureGroup<OpenItem>[] {
  const live = livePastures(pastures)
  const byId = new Map(animals.map((animal) => [animal.id, animal]))
  const barn: PastureGroup<OpenItem> = { key: 'barn', label: WHOLE_BARN_LABEL, rows: [] }
  const groups: PastureGroup<OpenItem>[] = live.map((row) => ({ key: row.id, label: row.name, rows: [] }))
  const none: PastureGroup<OpenItem> = { key: 'none', label: NO_PASTURE_LABEL, rows: [] }
  for (const item of items) {
    const ids = item.openHorseIds.filter((id) => id !== '*')
    // A chore with no named animals is for the whole barn, even though its open list names everyone.
    const wholeBarn = item.task.horseIds.length === 0 || item.openHorseIds.includes('*') || ids.length === 0
    if (wholeBarn) {
      barn.rows.push(item)
      continue
    }
    const seen = new Set<string>()
    for (const id of ids) {
      const animal = byId.get(id)
      const own = animal ? pastureOf(animal, live) : null
      const key = own ? own.id : 'none'
      if (seen.has(key)) continue
      seen.add(key)
      ;(groups.find((group) => group.key === key) ?? none).rows.push(item)
    }
  }
  return [barn, ...groups, none].filter((group) => group.rows.length > 0)
}

/** Whole-barn chores stay in every filter because they cover every pasture. */
export function filterChoreGroups(groups: PastureGroup<OpenItem>[], filter: PastureFilter): PastureGroup<OpenItem>[] {
  if (filter === 'all') return groups
  return groups.filter((group) => group.key === filter || group.key === 'barn')
}

/** Chips for the filter row. "No pasture" shows only when some animal has none. */
export function filterChoices(pastures: Pasture[], animals: Horse[]): { key: PastureFilter; label: string }[] {
  const live = livePastures(pastures)
  const choices: { key: PastureFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    ...live.map((row) => ({ key: row.id, label: row.name })),
  ]
  if (animals.some((animal) => !pastureOf(animal, live))) choices.push({ key: 'none', label: NO_PASTURE_LABEL })
  return choices
}

export function cleanPastureName(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, PASTURE_NAME_MAX)
}

export function pastureNameError(value: string, pastures: Pasture[], ignoreId?: string): string | null {
  const clean = cleanPastureName(value)
  if (!clean) return 'Give the pasture a name.'
  const dupe = livePastures(pastures).some((row) => row.id !== ignoreId && row.name.toLowerCase() === clean.toLowerCase())
  return dupe ? 'There is already a pasture with that name.' : null
}

interface Stamp {
  now: string
  deviceId: string
}

export function planPastureAdd(input: { name: string; pastures: Pasture[]; id: string; role: BarnRole; coOwner?: boolean | null } & Stamp): { row: Pasture } | { error: string } {
  if (!canManagePastures(input.role, input.coOwner)) return { error: 'Only the owner or a co-owner can change pastures.' }
  const error = pastureNameError(input.name, input.pastures)
  if (error) return { error }
  const sort = livePastures(input.pastures).reduce((max, row) => Math.max(max, row.sort + 1), 0)
  return {
    row: {
      id: input.id,
      name: cleanPastureName(input.name),
      sort,
      createdAt: input.now,
      updatedAt: input.now,
      deletedAt: null,
      syncStatus: 'local',
      deviceId: input.deviceId,
    },
  }
}

export function planPastureRename(input: { existing: Pasture; name: string; pastures: Pasture[]; role: BarnRole; coOwner?: boolean | null } & Stamp): { row: Pasture } | { error: string } {
  if (!canManagePastures(input.role, input.coOwner)) return { error: 'Only the owner or a co-owner can change pastures.' }
  const error = pastureNameError(input.name, input.pastures, input.existing.id)
  if (error) return { error }
  return { row: { ...input.existing, name: cleanPastureName(input.name), updatedAt: input.now, syncStatus: 'local' } }
}

/** Soft delete. Animals that were in it become "No pasture" on screen. Nothing is erased. */
export function planPastureRemove(input: { existing: Pasture; role: BarnRole; coOwner?: boolean | null } & Stamp): { row: Pasture } | { error: string } {
  if (!canManagePastures(input.role, input.coOwner)) return { error: 'Only the owner or a co-owner can change pastures.' }
  return { row: { ...input.existing, deletedAt: input.now, updatedAt: input.now, syncStatus: 'local' } }
}

export function animalsInPasture(animals: Horse[], pastureId: string): Horse[] {
  return animals.filter((animal) => animal.pastureId === pastureId && !animal.deletedAt && !animal.archived)
}

/** One-line count for the settings list: "3 animals". */
export function pastureCountLabel(count: number): string {
  return count === 1 ? '1 animal' : `${count} animals`
}

/** Kept so a pasture heading can say what lives there without naming every animal. */
export function pastureKinds(animals: Horse[]): string {
  const horses = animals.filter((animal) => animalType(animal) === 'horse').length
  const others = animals.length - horses
  const parts: string[] = []
  if (horses > 0) parts.push(horses === 1 ? '1 horse' : `${horses} horses`)
  if (others > 0) parts.push(others === 1 ? '1 other' : `${others} others`)
  return parts.join(' · ')
}

export const SEVERAL_PASTURES_LABEL = 'Several pastures'

export interface PastureSpanRow {
  key: string
  label: string
  names: string[]
}

/**
 * The named animals a chore still covers, under their pastures (in pasture order, "No pasture" last).
 * Empty for a whole-barn chore.
 */
export function chorePastureSpan(item: Pick<OpenItem, 'task' | 'openHorseIds'>, animals: Horse[], pastures: Pasture[]): PastureSpanRow[] {
  const ids = item.openHorseIds.filter((id) => id !== '*')
  if (item.task.horseIds.length === 0 || item.openHorseIds.includes('*') || ids.length === 0) return []
  const picked = ids.flatMap((id) => {
    const animal = animals.find((row) => row.id === id && !row.deletedAt)
    return animal ? [animal] : []
  })
  return groupAnimals(picked, pastures).map((group) => ({ key: group.key, label: group.label, names: group.rows.map((row) => row.name) }))
}

/** "Front Field: Daisy · Back Paddock: Copper, Cooper · Run-in Lot: Biscuit" */
export function pastureNamesPhrase(span: PastureSpanRow[]): string {
  return span.map((row) => row.label + ': ' + row.names.join(', ')).join(' · ')
}

/** Plain words for what one check-off marks when a chore spans pastures. */
export function oneCheckoffCovers(span: PastureSpanRow[]): string {
  const count = span.reduce((sum, row) => sum + row.names.length, 0)
  return count === 1 ? 'One check-off covers this animal.' : 'One check-off covers all ' + count + ' animals.'
}

/**
 * Today's chores for the pasture view. With "All", every chore shows once: a named chore whose animals
 * are in two or more pastures sits under "Several pastures" (one card, animals grouped inside).
 * With one pasture picked, a chore shows under that pasture if any of its animals live there.
 */
export function groupChoresForView(
  items: OpenItem[],
  animals: Horse[],
  pastures: Pasture[],
  filter: PastureFilter,
): PastureGroup<OpenItem>[] {
  if (filter !== 'all') return filterChoreGroups(groupChores(items, animals, pastures), filter)
  const live = livePastures(pastures)
  const barn: PastureGroup<OpenItem> = { key: 'barn', label: WHOLE_BARN_LABEL, rows: [] }
  const several: PastureGroup<OpenItem> = { key: 'several', label: SEVERAL_PASTURES_LABEL, rows: [] }
  const groups: PastureGroup<OpenItem>[] = live.map((row) => ({ key: row.id, label: row.name, rows: [] }))
  const none: PastureGroup<OpenItem> = { key: 'none', label: NO_PASTURE_LABEL, rows: [] }
  for (const item of items) {
    const span = chorePastureSpan(item, animals, pastures)
    if (span.length === 0) {
      barn.rows.push(item)
      continue
    }
    if (span.length > 1) {
      several.rows.push(item)
      continue
    }
    ;(groups.find((group) => group.key === span[0]!.key) ?? none).rows.push(item)
  }
  return [barn, several, ...groups, none].filter((group) => group.rows.length > 0)
}
