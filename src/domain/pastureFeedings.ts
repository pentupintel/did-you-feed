import { animalsOnFeeding, todayFeedingGroups, type TodayFeedGroup } from './animalFeeding'
import { groupAnimals, type PastureGroup } from './pastures'
import type { AnimalFeeding, FeedLine, Horse, MealItem, Pasture, Task } from './types'

/** A feeding with no named animals is the whole barn (morning, evening). */
export function isWholeBarnFeeding(task: Pick<Task, 'kind' | 'horseIds'>): boolean {
  return task.kind === 'feeding' && (task.horseIds.length === 0 || task.horseIds.includes('*'))
}

export interface PastureFeedRow {
  animal: Horse
  /** What this animal gets at this feeding, if the barn has filled it in. */
  items: string[]
  /** Already checked off for this feeding today. */
  fed: boolean
}

export interface PastureFeeding {
  groups: PastureGroup<PastureFeedRow>[]
  /** Feed text that is not on any feeding time. Shown the same way as before. */
  unscheduled: TodayFeedGroup[]
}

/**
 * The animals a whole-barn feeding covers, under pasture headings ("No pasture" last).
 * This only changes how the list is shown. Check-offs and the data behind them stay as they are.
 */
export function feedingByPasture(input: {
  task: Pick<Task, 'id' | 'horseIds'>
  animals: Horse[]
  pastures: Pasture[]
  lines: FeedLine[]
  feedings: AnimalFeeding[]
  meals?: MealItem[]
  /** The chore's open list. '*' means nobody has been checked off yet. */
  openHorseIds?: string[]
}): PastureFeeding {
  const covered = animalsOnFeeding(input.task, input.animals, input.feedings)
  const text = todayFeedingGroups({
    task: input.task,
    animals: input.animals,
    lines: input.lines,
    feedings: input.feedings,
    meals: input.meals,
  })
  const itemsOf = new Map(text.feeding.map((row) => [row.animalId, row.items]))
  const open = input.openHorseIds
  const checkedOff = (id: string) => Boolean(open && !open.includes('*') && !open.includes(id))
  const byName = (a: Horse, b: Horse) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
  const groups = groupAnimals([...covered].sort(byName), input.pastures).map((group) => ({
    key: group.key,
    label: group.label,
    rows: group.rows.map((animal) => ({ animal, items: itemsOf.get(animal.id) ?? [], fed: checkedOff(animal.id) })),
  }))
  return { groups, unscheduled: text.unscheduled }
}

/** "3 animals" for a pasture heading on the feeding sheet. */
export function pastureFeedCount(count: number): string {
  return count === 1 ? '1 animal' : `${count} animals`
}
