import { feedDisplayText, feedItemLabel, itemsForFeeding, parseFeedLineText, unscheduledForAnimal } from '../domain/feedMenu'
import type { AnimalFeeding, FeedLine, FeedLinePhoto, Horse, MealItem } from '../domain/types'

/** Photos that can actually be shown: a phone copy or a shared path. */
export function shownFeedPhotos(photos: FeedLinePhoto[] | null | undefined): FeedLinePhoto[] {
  return (photos ?? [])
    .filter((photo) => Boolean(photo && (photo.dataUrl || photo.path)))
    .sort((a, b) => a.slot - b.slot)
}

export interface FeedViewItem {
  text: string
  photos: FeedLinePhoto[]
}

function norm(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

function lineName(line: FeedLine): string {
  const parsed = parseFeedLineText(line.text)
  return norm(parsed.name || feedDisplayText(line.text))
}

function photosOfLine(lines: FeedLine[], lineId: string | null | undefined): FeedLinePhoto[] {
  if (!lineId) return []
  const line = lines.find((row) => row.id === lineId && !row.deletedAt)
  return shownFeedPhotos(line?.photos)
}

/**
 * The saved feed a meal row belongs to. Meal rows keep the feed line they came from (lineId).
 * An older meal row with no link is matched only when exactly one of this animal's saved feeds has the same name.
 */
function mealLineId(meal: MealItem, animalId: string, lines: FeedLine[]): string | null {
  const mine = lines.filter((line) => line.horseId === animalId && !line.deletedAt && line.text.trim())
  if (meal.lineId && mine.some((line) => line.id === meal.lineId)) return meal.lineId
  const name = norm(feedDisplayText(meal.name).split(' · ')[0])
  if (!name) return null
  const same = mine.filter((line) => lineName(line) === name)
  return same.length === 1 ? same[0].id : null
}

function photosForMenuItem(item: { id: string; photos: FeedLinePhoto[] }, animalId: string, lines: FeedLine[], meals: MealItem[]): FeedLinePhoto[] {
  const own = shownFeedPhotos(item.photos)
  if (own.length > 0) return own
  if (item.id.startsWith('meal-')) {
    const mealId = item.id.slice('meal-'.length)
    const meal = meals.find((row) => row.id === mealId)
    if (meal) return photosOfLine(lines, mealLineId(meal, animalId, lines))
    return []
  }
  return photosOfLine(lines, item.id)
}

/**
 * What one animal gets at one feeding, each with its feed photos.
 * The words are the same ones the check-off sheet already shows (checkoffFeedLines).
 */
export function feedingViewItems(input: {
  animal: Horse
  taskId: string
  lines: FeedLine[]
  feedings: AnimalFeeding[]
  meals?: MealItem[]
}): FeedViewItem[] {
  const meals = input.meals ?? []
  return itemsForFeeding({ animal: input.animal, taskId: input.taskId, lines: input.lines, feedings: input.feedings, meals })
    .map((item) => ({ text: feedItemLabel(item), photos: photosForMenuItem(item, input.animal.id, input.lines, meals) }))
    .filter((item) => Boolean(item.text))
}

/** Feed text that is not on a feeding time, each with its feed photos. */
export function unscheduledViewItems(input: {
  animal: Horse
  lines: FeedLine[]
  feedings: AnimalFeeding[]
  meals?: MealItem[]
}): FeedViewItem[] {
  const meals = input.meals ?? []
  return unscheduledForAnimal({ animal: input.animal, lines: input.lines, feedings: input.feedings, meals })
    .map((item) => ({ text: feedItemLabel(item), photos: photosForMenuItem(item, input.animal.id, input.lines, meals) }))
    .filter((item) => Boolean(item.text))
}

/**
 * Photos for the words shown on a feeding row. Uses the matching item when the words agree,
 * otherwise the first item with the same words. Old profile text with no saved feed has no photos.
 */
export function photosForShownText(text: string, view: FeedViewItem[], index: number): FeedLinePhoto[] {
  const at = view[index]
  if (at && at.text === text) return at.photos
  return view.find((item) => item.text === text)?.photos ?? []
}
