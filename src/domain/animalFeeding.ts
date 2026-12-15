import { feedItemLabel, feedRowSkipped, itemsForFeeding, mealsForAnimal, unscheduledForAnimal } from './feedMenu'
import type { AnimalFeeding, FeedLine, Horse, Task } from './types'

export const FEEDING_FIELDS = [
  { key: 'grain', label: 'Grain' },
  { key: 'hay', label: 'Hay' },
  { key: 'supplements', label: 'Supplements' },
  { key: 'medications', label: 'Medications' },
] as const

export type FeedingFieldKey = (typeof FEEDING_FIELDS)[number]['key']

export interface AnimalFeedingDraft {
  id: string
  taskId: string
  grain: string
  hay: string
  supplements: string
  medications: string
}

export function feedingChores(tasks: Task[]): Task[] {
  return tasks
    .filter((task) => !task.deletedAt && task.kind === 'feeding')
    .sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title))
}

/** Chores that include this animal. A blank horse list is the whole barn. A cow-only chore is not. */
export function feedingChoresForAnimal(tasks: Task[], animalId: string): Task[] {
  return feedingChores(tasks).filter(
    (task) => task.horseIds.length === 0 || task.horseIds.includes('*') || task.horseIds.includes(animalId),
  )
}

export function filledFeedingFields(row: Pick<AnimalFeeding, FeedingFieldKey>): { label: string; value: string }[] {
  return FEEDING_FIELDS.flatMap((field) => {
    const value = row[field.key].trim()
    return value ? [{ label: field.label, value }] : []
  })
}

/** True only when this animal's own feeding row says they skip that barn time. */
export function animalSkipsFeeding(animal: Horse, taskId: string, feedings: AnimalFeeding[]): boolean {
  if (!animal.feedByTime) return false
  const row = feedings.find((item) => item.horseId === animal.id && item.taskId === taskId && !item.deletedAt)
  return row ? feedRowSkipped(row.grain) : false
}

export function animalsOnFeeding(
  task: Pick<Task, 'id' | 'horseIds'>,
  animals: Horse[],
  feedings: AnimalFeeding[] = [],
): Horse[] {
  const active = animals.filter(
    (animal) => !animal.deletedAt && !animal.archived && !animalSkipsFeeding(animal, task.id, feedings),
  )
  if (task.horseIds.length === 0 || task.horseIds.includes('*')) return active
  return active.filter((animal) => task.horseIds.includes(animal.id))
}

/** What a feeding check-off shows: this feeding's items, name and amount. */
export function checkoffFeedLines(input: {
  animal: Horse
  taskId: string
  feedings: AnimalFeeding[]
  lines: FeedLine[]
  meals?: import('./types').MealItem[]
}): string[] {
  return itemsForFeeding(input).map((item) => feedItemLabel(item)).filter(Boolean)
}

/** Loading, a real empty plan, or a plan that has items. */
export function feedingPlanMessage(loading: boolean, lineCount: number): 'loading' | 'empty' | 'ready' {
  if (loading) return 'loading'
  if (lineCount === 0) return 'empty'
  return 'ready'
}

/** Same words the care card uses for feed text that is not on a time. */
export const UNSCHEDULED_FEEDING = 'Not on a feeding yet'

export interface TodayFeedGroup {
  animalId: string
  name: string
  items: string[]
}

function hasStoredFeedPlan(animalId: string, lines: FeedLine[], feedings: AnimalFeeding[], meals: import('./types').MealItem[]): boolean {
  if (lines.some((line) => line.horseId === animalId && !line.deletedAt)) return true
  if (feedings.some((row) => row.horseId === animalId && !row.deletedAt)) return true
  return mealsForAnimal(meals, animalId).length > 0
}

/**
 * What a Today feeding sheet lists.
 * Old feed text with no lines, meals, or per-slot rows is shown for the sitter.
 * It is not stored as a slot. Timed animals with no slot data keep the profile's label.
 */
export function todayFeedingGroups(input: {
  task: Pick<Task, 'id' | 'horseIds'>
  animals: Horse[]
  lines: FeedLine[]
  feedings: AnimalFeeding[]
  meals?: import('./types').MealItem[]
}): { feeding: TodayFeedGroup[]; unscheduled: TodayFeedGroup[] } {
  const meals = input.meals ?? []
  const feeding: TodayFeedGroup[] = []
  const unscheduled: TodayFeedGroup[] = []
  for (const animal of animalsOnFeeding(input.task, input.animals, input.feedings)) {
    const slot = itemsForFeeding({
      animal,
      taskId: input.task.id,
      lines: input.lines,
      feedings: input.feedings,
      meals,
    })
      .map((item) => feedItemLabel(item))
      .filter(Boolean)
    if (slot.length > 0) {
      feeding.push({ animalId: animal.id, name: animal.name, items: slot })
      continue
    }
    if (hasStoredFeedPlan(animal.id, input.lines, input.feedings, meals)) continue
    const text = [animal.feed, animal.supplements].map((part) => (part ?? '').trim()).filter(Boolean)
    if (text.length === 0) continue
    const group = { animalId: animal.id, name: animal.name, items: text }
    if (animal.feedByTime) unscheduled.push(group)
    else feeding.push(group)
  }
  return { feeding, unscheduled }
}

/** The feeding plan on the care card. Empty slots are omitted. Items with no time sit in their own block. */
export function feedingPlanSections(input: {
  animal: Horse
  tasks: Task[]
  lines: FeedLine[]
  feedings: AnimalFeeding[]
  meals?: import('./types').MealItem[]
}): { id: string; title: string; lines: string[] }[] {
  const chores = feedingChoresForAnimal(input.tasks, input.animal.id).filter(
    (task) => !animalSkipsFeeding(input.animal, task.id, input.feedings),
  )
  const sections = chores.flatMap((task) => {
    const lines = checkoffFeedLines({
      animal: input.animal,
      taskId: task.id,
      feedings: input.feedings,
      lines: input.lines,
      meals: input.meals,
    })
    return lines.length > 0 ? [{ id: task.id, title: task.title, lines }] : []
  })
  const loose = unscheduledForAnimal(input).map((item) => feedItemLabel(item)).filter(Boolean)
  if (loose.length > 0) sections.push({ id: 'unscheduled', title: UNSCHEDULED_FEEDING, lines: loose })
  return sections
}

export function planAnimalFeedingSaves(input: {
  horseId: string
  deviceId: string
  now: string
  existing: AnimalFeeding[]
  drafts: AnimalFeedingDraft[]
}): AnimalFeeding[] {
  const rows: AnimalFeeding[] = []
  for (const draft of input.drafts) {
    const prior = input.existing.find((row) => row.id === draft.id)
    const grain = draft.grain.trim()
    const hay = draft.hay.trim()
    const supplements = draft.supplements.trim()
    const medications = draft.medications.trim()
    const any = Boolean(grain || hay || supplements || medications)
    if (!any && !prior) continue
    rows.push({
      id: draft.id,
      horseId: input.horseId,
      taskId: draft.taskId,
      grain,
      hay,
      supplements,
      medications,
      createdAt: prior?.createdAt ?? input.now,
      updatedAt: input.now,
      deletedAt: null,
      syncStatus: 'local',
      deviceId: prior?.deviceId ?? input.deviceId,
    })
  }
  return rows
}
