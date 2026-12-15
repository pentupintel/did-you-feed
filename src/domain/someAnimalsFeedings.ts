import { formatTime, minutesOfDay } from './dates'
import type { Horse, MealItem, Task } from './types'
import { repeatKey, wholeBarnKey } from '../data/taskDedupe'

/**
 * A feeding made with "Add a feeding for some animals": it names the animals that eat,
 * and repeats every day or on set weekdays. These are not part of the whole-barn schedule.
 */
export function isSomeAnimalsFeeding(task: Pick<Task, 'deletedAt' | 'kind' | 'horseIds' | 'repeat'>): boolean {
  if (task.deletedAt || task.kind !== 'feeding') return false
  if (wholeBarnKey(task.horseIds) === '*') return false
  const key = repeatKey(task.repeat)
  return key === 'daily' || key.startsWith('weekdays:')
}

export function someAnimalsFeedings(tasks: Task[]): Task[] {
  return tasks
    .filter(isSomeAnimalsFeeding)
    .sort((a, b) => minutesOfDay(a.time) - minutesOfDay(b.time) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
}

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** "Copper, Daisy, Cooper, Biscuit". Animals no longer in the barn are left out. */
export function feedingAnimalsLabel(task: Pick<Task, 'horseIds'>, animals: Pick<Horse, 'id' | 'name' | 'deletedAt'>[]): string {
  const names = task.horseIds
    .map((id) => animals.find((animal) => animal.id === id && !animal.deletedAt)?.name?.trim() ?? '')
    .filter(Boolean)
  return names.length > 0 ? names.join(', ') : 'Some animals'
}

/** "Noon feeding · 12:00 PM · Copper, Daisy, Cooper, Biscuit" */
export function someAnimalsFeedingSummary(
  task: Pick<Task, 'title' | 'time' | 'horseIds' | 'repeat'>,
  animals: Pick<Horse, 'id' | 'name' | 'deletedAt'>[],
): string {
  const parts = [task.title.trim() || 'Feeding', formatTime(task.time), feedingAnimalsLabel(task, animals)]
  if (task.repeat.type === 'weekdays') {
    const days = [...new Set(task.repeat.days)].sort((a, b) => a - b).map((day) => DAY_SHORT[day]).filter(Boolean)
    if (days.length > 0) parts.push(days.join(', '))
  }
  return parts.join(' · ')
}

export function removeSomeAnimalsFeedingPrompt(title: string): string {
  return 'Remove ' + (title.trim() || 'this feeding') + '? It leaves Today and this list. Past check-offs stay.'
}

export interface MealDraftRow {
  horseId: string
  lineId: string | null
  name: string
  amount: string
  unit: string
  prep: string
}

/**
 * Meal rows to write when a feeding for some animals is saved.
 * A row that is still picked keeps its id. A row that was unticked is soft-deleted.
 */
export function planMealItemSave(input: {
  taskId: string
  existing: MealItem[]
  picked: MealDraftRow[]
  now: string
  deviceId: string
  id: () => string
}): MealItem[] {
  const mine = input.existing.filter((row) => row.taskId === input.taskId && !row.deletedAt)
  const used = new Set<string>()
  const writes: MealItem[] = []
  for (const pick of input.picked) {
    const prior = mine.find(
      (row) => !used.has(row.id) && row.horseId === pick.horseId && (pick.lineId ? row.lineId === pick.lineId : row.name === pick.name),
    )
    if (prior) used.add(prior.id)
    writes.push({
      id: prior?.id ?? input.id(),
      horseId: pick.horseId,
      taskId: input.taskId,
      lineId: pick.lineId,
      name: pick.name,
      amount: pick.amount,
      unit: pick.unit,
      prep: pick.prep,
      createdAt: prior?.createdAt ?? input.now,
      updatedAt: input.now,
      deletedAt: null,
      syncStatus: 'local',
      deviceId: input.deviceId,
    })
  }
  for (const row of mine) {
    if (!used.has(row.id)) writes.push({ ...row, deletedAt: input.now, updatedAt: input.now, syncStatus: 'local' })
  }
  return writes
}
