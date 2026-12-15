import type { AnimalFeeding, FeedLine, FeedLinePhoto, Horse, MealItem, Task } from './types'
import { CHECK_AMOUNT_NOTE, cleanMealFields, mealNeedsReview } from './feedInstruction'
import { FEED_PHOTO_CAP, planFeedSaves, type FeedDraft, type FeedDraftPhoto } from './feedLine'

export const FEED_ITEM_KINDS = [
  { id: 'feed', label: 'Feed' },
  { id: 'hay', label: 'Hay' },
  { id: 'supplement', label: 'Supplement' },
  { id: 'medication', label: 'Medication' },
] as const

export type FeedItemKind = (typeof FEED_ITEM_KINDS)[number]['id']

export interface FeedMenuItem {
  id: string
  name: string
  amount: string
  kind: FeedItemKind | ''
  photos: FeedLinePhoto[]
  /** Empty means this item is not on a feeding time. A list means only those chores. */
  taskIds: string[] | null
}

export interface FeedingPick {
  lineId: string
  amount: string
}

const KIND_IDS = new Set<string>(FEED_ITEM_KINDS.map((item) => item.id))

export function formatFeedLineText(item: { name: string; amount: string; kind: FeedItemKind | '' }): string {
  const name = item.name.trim()
  const amount = item.amount.trim()
  const body = amount ? `${name} · ${amount}` : name
  return item.kind ? `[${item.kind}] ${body}` : body
}

const FEED_TAG = /^\[(feed|hay|supplement|medication)\]\s*/i

/** What people read. A stored kind tag such as "[feed] " is never shown. The stored text is not changed. */
export function feedDisplayText(text: string | null | undefined): string {
  return (text ?? '').trim().replace(FEED_TAG, '').trim()
}

/** The stored tag, such as "[feed] ", or nothing. */
export function feedTagPrefix(text: string | null | undefined): string {
  const match = (text ?? '').trim().match(FEED_TAG)
  return match ? '[' + match[1].toLowerCase() + '] ' : ''
}

/** A name typed over the shown words keeps the stored kind tag. A tag typed by hand wins. */
export function withFeedTag(stored: string, typed: string): string {
  if (!typed.trim() || FEED_TAG.test(typed.trim())) return typed
  return feedTagPrefix(stored) + typed
}

export function parseFeedLineText(text: string): { name: string; amount: string; kind: FeedItemKind | '' } {
  let raw = text.trim()
  let kind: FeedItemKind | '' = ''
  const tag = raw.match(/^\[(feed|hay|supplement|medication)\]\s*/i)
  if (tag && KIND_IDS.has(tag[1].toLowerCase())) {
    kind = tag[1].toLowerCase() as FeedItemKind
    raw = raw.slice(tag[0].length).trim()
  }
  const splitAt = raw.lastIndexOf(' · ')
  if (splitAt > 0) {
    return { name: raw.slice(0, splitAt).trim(), amount: raw.slice(splitAt + 3).trim(), kind }
  }
  return { name: raw, amount: '', kind }
}

/** A meal amount stays on its own feed. Carrots never pick up another feed's flakes. */
export function amountForThisFeed(
  item: { id: string; name: string; amount: string },
  pick: { lineId: string; amount: string },
  others: { id: string; name: string; amount: string }[],
): string {
  if (pick.lineId !== item.id) return ''
  const typed = pick.amount.trim()
  if (typed) return mentionsAnotherFeed(typed, item.name, others) ? '' : typed
  const usual = item.amount.trim()
  if (!usual || mentionsAnotherFeed(usual, item.name, others)) return ''
  return usual
}

function mentionsAnotherFeed(amount: string, ownName: string, others: { name: string }[]): boolean {
  const clean = amount.toLowerCase()
  const own = ownName.trim().toLowerCase()
  return others.some((other) => {
    const name = other.name.trim().toLowerCase()
    if (!name || name === own || name.length < 3) return false
    return clean.includes(name)
  })
}

export function feedItemLabel(item: { name: string; amount: string }): string {
  const name = item.name.trim()
  const amount = item.amount.trim()
  if (!name) return amount
  return amount ? `${name} · ${amount}` : name
}

function norm(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** True when a leftover note is already the same words as a master item. */
export function textCovered(text: string, items: { name: string; amount?: string; raw?: string }[]): boolean {
  const needle = norm(text)
  if (!needle) return true
  return items.some((item) => {
    const name = norm(item.name)
    const raw = norm(item.raw ?? '')
    const withAmount = norm(`${item.name} ${item.amount ?? ''}`)
    const candidates = [name, raw, withAmount].filter(Boolean)
    return candidates.some((candidate) => candidate === needle || candidate.includes(needle) || needle.includes(candidate))
  })
}

function photosOf(line: FeedLine | undefined): FeedLinePhoto[] {
  return (line?.photos ?? []).filter((photo) => photo.slot >= 0 && photo.slot < FEED_PHOTO_CAP)
}

function itemFromText(id: string, text: string, kind: FeedItemKind | '', taskIds: string[] | null): FeedMenuItem | null {
  const clean = text.trim()
  if (!clean) return null
  const parsed = parseFeedLineText(clean)
  return {
    id,
    name: parsed.name || clean,
    amount: parsed.amount,
    kind: parsed.kind || kind,
    photos: [],
    taskIds,
  }
}

/**
 * Feed lines win. Hidden morning/evening notes are not copied when a line already says the same thing.
 * They become items only when this animal has no feed lines, or the note is different from every line.
 */
export function masterItems(input: { animal: Horse; lines: FeedLine[]; feedings: AnimalFeeding[] }): FeedMenuItem[] {
  const mine = input.lines
    .filter((line) => line.horseId === input.animal.id && !line.deletedAt && line.text.trim())
    .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt))
  const items: FeedMenuItem[] = mine.map((line) => {
    const parsed = parseFeedLineText(line.text)
    return {
      id: line.id,
      name: parsed.name || line.text.trim(),
      amount: parsed.amount,
      kind: parsed.kind,
      photos: photosOf(line),
      taskIds: null,
    }
  })
  const coveredBy = () => items.map((item) => ({ name: item.name, amount: item.amount, raw: formatFeedLineText(item) }))
  const add = (id: string, text: string, kind: FeedItemKind | '', taskIds: string[] | null) => {
    if (textCovered(text, coveredBy())) return
    const next = itemFromText(id, text, kind, taskIds)
    if (next) items.push(next)
  }
  add(`legacy-feed-${input.animal.id}`, input.animal.feed ?? '', '', null)
  add(`legacy-supplements-${input.animal.id}`, input.animal.supplements ?? '', 'supplement', null)
  const timed = input.feedings.filter((row) => row.horseId === input.animal.id && !row.deletedAt && !parseFeedPicks(row.grain))
  const hasLines = mine.length > 0
  for (const row of timed) {
    const fields: { key: 'grain' | 'hay' | 'supplements' | 'medications'; kind: FeedItemKind }[] = [
      { key: 'grain', kind: 'feed' },
      { key: 'hay', kind: 'hay' },
      { key: 'supplements', kind: 'supplement' },
      { key: 'medications', kind: 'medication' },
    ]
    for (const field of fields) {
      const text = row[field.key].trim()
      if (!text) continue
      if (hasLines && textCovered(text, coveredBy())) continue
      if (!hasLines || !textCovered(text, coveredBy())) add(`legacy-${row.taskId}-${field.key}`, text, field.kind, [row.taskId])
    }
  }
  return items
}

export function draftsFromMenu(items: FeedMenuItem[]): FeedDraft[] {
  return items.map((item) => {
    const photos: FeedDraft['photos'] = [null, null, null]
    for (const photo of item.photos) {
      if (photo.slot >= 0 && photo.slot < FEED_PHOTO_CAP) {
        photos[photo.slot] = { dataUrl: photo.dataUrl, path: photo.path }
      }
    }
    return {
      id: item.id,
      text: formatFeedLineText(item),
      name: item.name,
      amount: item.amount,
      kind: item.kind,
      photos,
      taskIds: item.taskIds,
    }
  })
}

export function draftPhotos(photos: FeedDraft['photos']): FeedLinePhoto[] {
  return photos.flatMap((photo: FeedDraftPhoto | null, slot) =>
    photo && (photo.dataUrl || photo.path) ? [{ slot, dataUrl: photo.dataUrl, path: photo.path }] : [],
  )
}

export function parseFeedPicks(grain: string): FeedingPick[] | null {
  const raw = grain.trim()
  if (!raw.startsWith('{')) return null
  try {
    const parsed = JSON.parse(raw) as { feedPicks?: unknown }
    if (!parsed || !Array.isArray(parsed.feedPicks)) return null
    const picks: FeedingPick[] = []
    for (const pick of parsed.feedPicks) {
      if (!pick || typeof pick !== 'object') continue
      const lineId = String((pick as { lineId?: unknown }).lineId ?? '').trim()
      if (!lineId) continue
      picks.push({ lineId, amount: String((pick as { amount?: unknown }).amount ?? '').trim() })
    }
    return picks
  } catch {
    return null
  }
}

export function formatFeedPicks(picks: FeedingPick[], skipped = false): string {
  const body: { feedPicks: { lineId: string; amount: string }[]; skipped?: true } = {
    feedPicks: picks.map((pick) => ({ lineId: pick.lineId, amount: pick.amount.trim() })),
  }
  if (skipped) body.skipped = true
  return JSON.stringify(body)
}

/** This animal is not fed at this barn time. Stored in the existing grain JSON. */
export function feedRowSkipped(grain: string): boolean {
  const raw = grain.trim()
  if (!raw.startsWith('{')) return false
  try {
    const parsed = JSON.parse(raw) as { skipped?: unknown }
    return parsed?.skipped === true
  } catch {
    return false
  }
}

function mealHorseId(horseId: string | null | undefined): string | null {
  const clean = (horseId ?? '').trim()
  if (!clean || clean === 'null' || clean === 'undefined') return null
  return clean
}

/** The same words the profile uses for a meal row, such as "Beet pulp · 1 cup". */
export function mealSlotLabel(row: Pick<MealItem, 'name' | 'amount' | 'unit' | 'prep'>): string {
  // Build 123: an older row with the whole instruction in its name shows as written, flagged when unclear.
  if (mealNeedsReview(row)) {
    return [feedDisplayText(row.name), row.prep.trim(), CHECK_AMOUNT_NOTE].filter(Boolean).join(' · ')
  }
  row = cleanMealFields({ name: row.name, amount: row.amount, unit: row.unit, prep: row.prep })
  const name = feedDisplayText(row.name)
  const amount = [row.amount, row.unit].filter((part) => part.trim()).join(' ')
  const prep = row.prep.trim()
  return [name, amount, prep].filter(Boolean).join(' · ')
}

function mealInstruction(row: Pick<MealItem, 'name' | 'amount' | 'unit' | 'prep' | 'taskId'> & { id?: string }): FeedMenuItem | null {
  const name = mealSlotLabel(row)
  if (!name) return null
  const taskId = row.taskId.trim()
  return {
    id: row.id ? `meal-${row.id}` : `meal-${name}`,
    name,
    amount: '',
    kind: '',
    photos: [],
    taskIds: taskId ? [taskId] : null,
  }
}

/**
 * Meal rows the owner changed. The same id is written back.
 * A missing row is not created, and a row left out of the edit is not deleted.
 */
export function mealEditsToSave(loaded: MealItem[], edited: MealItem[]): MealItem[] {
  const prior = new Map(loaded.filter((row) => !row.deletedAt).map((row) => [row.id, row]))
  const writes: MealItem[] = []
  for (const row of edited) {
    const old = prior.get(row.id)
    if (!old) continue
    if (
      old.name === row.name &&
      old.amount === row.amount &&
      old.unit === row.unit &&
      old.prep === row.prep &&
      old.taskId === row.taskId &&
      old.horseId === row.horseId
    ) {
      continue
    }
    writes.push({
      ...old,
      name: row.name,
      amount: row.amount,
      unit: row.unit,
      prep: row.prep,
      taskId: old.taskId,
      horseId: old.horseId,
    })
  }
  return writes
}

/** This animal's meals only. A row with no horse id is not shown on anyone. */
export function mealsForAnimal(meals: MealItem[], animalId: string): MealItem[] {
  return meals.filter((row) => !row.deletedAt && mealHorseId(row.horseId) === animalId)
}

/** Meals for this animal at this feeding. A different animal, or a meal with no time, stays out. */
export function mealsForFeeding(input: {
  animalId: string
  taskId: string
  meals: MealItem[]
}): MealItem[] {
  const taskId = input.taskId.trim()
  if (!taskId) return []
  return mealsForAnimal(input.meals, input.animalId).filter((row) => row.taskId.trim() === taskId)
}

export function itemsForFeeding(input: {
  animal: Horse
  taskId: string
  lines: FeedLine[]
  feedings: AnimalFeeding[]
  meals?: MealItem[]
}): FeedMenuItem[] {
  const items = masterItems(input)
  const mine = input.feedings.filter((row) => row.horseId === input.animal.id && !row.deletedAt)
  const own = mine.find((row) => row.taskId === input.taskId)
  if (input.animal.feedByTime && own && feedRowSkipped(own.grain)) return []
  const ownPicks = own ? parseFeedPicks(own.grain) : null
  const shared = input.animal.feedByTime ? null : mine.map((row) => parseFeedPicks(row.grain)).find((picks) => picks)
  const picks = input.animal.feedByTime ? ownPicks : shared ?? ownPicks
  const picked = picks
    ? picks.flatMap((pick) => {
        const item = items.find((row) => row.id === pick.lineId)
        if (!item || !itemFitsSlot(item.taskIds, input.taskId)) return []
        return [{ ...item, amount: amountForThisFeed(item, pick, items) }]
      })
    : items.filter((item) => item.taskIds?.includes(input.taskId))
  return withMealPortions(picked, input.animal.id, input.taskId, input.meals ?? [], picks, Boolean(input.animal.feedByTime))
}

/**
 * Meal rows are the per-feeding truth. A feed line can say "2 qt AM, 2 qt PM" or be an
 * evening-only treat; its meal rows say what this one feeding gets.
 * - A picked line with a meal row at this feeding shows that row (name, amount, unit, prep).
 * - A picked line whose meal rows are all at other feedings is left out here.
 * - A line with no meal rows anywhere is shown as before.
 */
function withMealPortions(
  picked: FeedMenuItem[],
  animalId: string,
  taskId: string,
  meals: MealItem[],
  picks: FeedingPick[] | null,
  feedByTime: boolean,
): FeedMenuItem[] {
  const pickedLineIds = picks ? new Set(picks.map((pick) => pick.lineId)) : null
  const animalMeals = mealsForAnimal(meals, animalId)
  const here = mealsForFeeding({ animalId, taskId, meals })
  const linkedAnywhere = new Set(animalMeals.flatMap((row) => (row.lineId ? [row.lineId] : [])))
  const hereByLine = new Map<string, MealItem[]>()
  for (const row of here) {
    if (!row.lineId) continue
    hereByLine.set(row.lineId, [...(hereByLine.get(row.lineId) ?? []), row])
  }
  const out: FeedMenuItem[] = []
  const usedMeals = new Set<string>()
  for (const item of picked) {
    const rows = hereByLine.get(item.id)
    if (rows) {
      for (const row of rows) {
        usedMeals.add(row.id)
        const portion = mealInstruction(row)
        if (portion) out.push(portion)
      }
      continue
    }
    // One shared plan (not fed by the clock): a line whose amounts are set per feeding elsewhere
    // (e.g. a PM-only treat) stays off this feeding. Fed by the clock: the owner picked it for this feeding.
    if (!feedByTime && linkedAnywhere.has(item.id)) continue
    out.push(item)
  }
  for (const row of here) {
    if (usedMeals.has(row.id)) continue
    const portion = mealInstruction(row)
    if (!portion) continue
    // An item the owner unticked for this feeding stays off, even if an old meal row is left.
    if (row.lineId && pickedLineIds && !pickedLineIds.has(row.lineId)) continue
    if (!row.lineId && textCovered(portion.name, out)) continue
    out.push(portion)
  }
  return out
}

/** A slot starts with items already tied to it. Items with no time are left unchecked. */
export function defaultFeedingPicks(items: FeedMenuItem[], taskId: string | null, feedByTime: boolean): FeedingPick[] {
  return items
    .filter((item) => item.name.trim() && defaultPickFits(item.taskIds, taskId, feedByTime))
    .map((item) => ({ lineId: item.id, amount: '' }))
}

function itemFitsSlot(taskIds: string[] | null, taskId: string): boolean {
  if (!taskIds || taskIds.length === 0) return true
  return taskIds.includes(taskId)
}

function defaultPickFits(taskIds: string[] | null, taskId: string | null, feedByTime: boolean): boolean {
  if (!feedByTime || !taskId || !taskIds || taskIds.length === 0) return false
  return taskIds.includes(taskId)
}

/** Labels for one feeding card. A missing selection does not mean every item. */
export function editorSlotLabels(input: {
  items: { id: string; name: string; amount: string; taskIds?: string[] | null }[]
  taskId: string | null
  picks: FeedingPick[] | null
  feedByTime: boolean
}): string[] {
  const named = input.items.filter((item) => item.name.trim())
  if (input.picks) {
    return input.picks.flatMap((pick) => {
      const item = named.find((row) => row.id === pick.lineId)
      if (!item) return []
      const tags = item.taskIds ?? null
      if (tags && tags.length > 0 && input.taskId && !tags.includes(input.taskId)) return []
      if (tags && tags.length > 0 && !input.taskId) return []
      return [feedItemLabel({ name: item.name, amount: pick.amount || item.amount })]
    }).filter(Boolean)
  }
  if (input.feedByTime && input.taskId) {
    return named
      .flatMap((item) => (item.taskIds?.includes(input.taskId!) ? [feedItemLabel({ name: item.name, amount: item.amount })] : []))
      .filter(Boolean)
  }
  return []
}

/** Items that are not on this animal's feeding times. */
export function unscheduledForAnimal(input: {
  animal: Horse
  lines: FeedLine[]
  feedings: AnimalFeeding[]
  meals?: MealItem[]
}): FeedMenuItem[] {
  const items = masterItems(input)
  const picked = new Set<string>()
  for (const row of input.feedings) {
    if (row.horseId !== input.animal.id || row.deletedAt || feedRowSkipped(row.grain)) continue
    for (const pick of parseFeedPicks(row.grain) ?? []) picked.add(pick.lineId)
  }
  const loose = items.filter((item) => item.name.trim() && (!item.taskIds || item.taskIds.length === 0) && !picked.has(item.id))
  const meals = mealsForAnimal(input.meals ?? [], input.animal.id)
    .filter((row) => !row.taskId.trim())
    .flatMap((row) => {
      const item = mealInstruction(row)
      return item && !textCovered(item.name, loose) ? [item] : []
    })
  return [...loose, ...meals]
}

export function editorAsideLabels(input: {
  items: { id: string; name: string; amount: string; taskIds?: string[] | null }[]
  feedByTime: boolean
  allPicks: FeedingPick[] | null
  taskPicks: Record<string, FeedingPick[] | null>
}): { title: string; labels: string[] }[] {
  const named = input.items.filter((item) => item.name.trim())
  const picked = new Set<string>()
  const lists = input.feedByTime ? Object.values(input.taskPicks) : [input.allPicks]
  for (const list of lists) {
    for (const pick of list ?? []) picked.add(pick.lineId)
  }
  const unscheduled = named
    .filter((item) => (!item.taskIds || item.taskIds.length === 0) && !picked.has(item.id))
    .map((item) => feedItemLabel(item))
    .filter(Boolean)
  const aside: { title: string; labels: string[] }[] = []
  if (unscheduled.length > 0) aside.push({ title: 'Not on a feeding yet', labels: unscheduled })
  if (!input.feedByTime) {
    const timed = named
      .filter((item) => item.taskIds && item.taskIds.length > 0)
      .map((item) => feedItemLabel(item))
      .filter(Boolean)
    if (timed.length > 0) aside.push({ title: 'Only at one feeding', labels: timed })
  }
  return aside
}

export function planFeedingPickRows(input: {
  horseId: string
  deviceId: string
  now: string
  existing: AnimalFeeding[]
  taskIds: string[]
  feedByTime: boolean
  allPicks: FeedingPick[] | null
  byTask: Record<string, FeedingPick[] | null>
  /** Barn feeding times this animal does not get. Ignored unless feedByTime is on. */
  skippedTaskIds?: string[]
}): AnimalFeeding[] {
  const selections: { taskId: string; picks: FeedingPick[]; skipped: boolean }[] = []
  if (!input.feedByTime) {
    if (!input.allPicks) return []
    for (const taskId of input.taskIds) selections.push({ taskId, picks: input.allPicks, skipped: false })
  } else {
    const off = new Set(skippedFeedingIds(input.taskIds, input.skippedTaskIds ?? []))
    for (const taskId of input.taskIds) {
      const picks = input.byTask[taskId] ?? []
      if (off.has(taskId)) {
        selections.push({ taskId, picks, skipped: true })
        continue
      }
      if (!input.byTask[taskId]) continue
      selections.push({ taskId, picks, skipped: false })
    }
  }
  return selections.map((selection) => {
    const prior = input.existing.find(
      (row) => row.horseId === input.horseId && row.taskId === selection.taskId && !row.deletedAt,
    )
    return {
      id: prior?.id ?? crypto.randomUUID(),
      horseId: input.horseId,
      taskId: selection.taskId,
      grain: formatFeedPicks(selection.picks, selection.skipped),
      hay: prior?.hay ?? '',
      supplements: prior?.supplements ?? '',
      medications: prior?.medications ?? '',
      createdAt: prior?.createdAt ?? input.now,
      updatedAt: input.now,
      deletedAt: null,
      syncStatus: 'local' as const,
      deviceId: prior?.deviceId ?? input.deviceId,
    }
  })
}

export interface EditorFeedSelection {
  drafts: FeedDraft[]
  allPicks: FeedingPick[] | null
  byTask: Record<string, FeedingPick[] | null>
  skippedTaskIds: string[]
}

/**
 * What Edit profile shows for this animal.
 * Old per-slot text has no pick list. It is mapped onto the feeding it already belongs to,
 * so Morning stays Morning. A shared plan is not invented for text that has no time.
 */
export function editorFeedSelection(input: {
  animal: Horse
  lines: FeedLine[]
  feedings: AnimalFeeding[]
  taskIds: string[]
}): EditorFeedSelection {
  const items = masterItems(input)
  const mine = input.feedings.filter((row) => row.horseId === input.animal.id && !row.deletedAt)
  const drafts = draftsFromMenu(items)
  if (!input.animal.feedByTime) {
    let allPicks: FeedingPick[] | null = null
    for (const row of mine) {
      const picks = parseFeedPicks(row.grain)
      if (picks) {
        allPicks = picks
        break
      }
    }
    return { drafts, allPicks, byTask: {}, skippedTaskIds: [] }
  }
  const byTask: Record<string, FeedingPick[] | null> = {}
  const fromJson = new Set<string>()
  const skippedTaskIds: string[] = []
  for (const row of mine) {
    if (feedRowSkipped(row.grain)) skippedTaskIds.push(row.taskId)
    const picks = parseFeedPicks(row.grain)
    if (picks) {
      byTask[row.taskId] = picks
      fromJson.add(row.taskId)
    }
  }
  for (const item of items) {
    if (!item.name.trim() || !item.taskIds?.length) continue
    for (const taskId of item.taskIds) {
      if (!input.taskIds.includes(taskId) || fromJson.has(taskId)) continue
      const list = byTask[taskId] ?? []
      list.push({ lineId: item.id, amount: '' })
      byTask[taskId] = list
    }
  }
  return { drafts, allPicks: null, byTask, skippedTaskIds }
}

function pickSignature(picks: FeedingPick[] | null | undefined): string {
  return JSON.stringify((picks ?? []).map((pick) => ({ lineId: pick.lineId, amount: pick.amount })))
}

function sameByTask(a: Record<string, FeedingPick[] | null>, b: Record<string, FeedingPick[] | null>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) {
    if (pickSignature(a[key]) !== pickSignature(b[key])) return false
  }
  return true
}

function draftSignature(draft: FeedDraft): string {
  return JSON.stringify({
    id: draft.id,
    text: draft.text,
    name: draft.name ?? '',
    amount: draft.amount ?? '',
    kind: draft.kind ?? '',
    taskIds: draft.taskIds ?? null,
    photos: draft.photos.map((photo) => (photo ? { dataUrl: photo.dataUrl, path: photo.path } : null)),
  })
}

function sameDraftList(a: FeedDraft[], b: FeedDraft[]): boolean {
  return a.length === b.length && a.every((draft, index) => draftSignature(draft) === draftSignature(b[index]!))
}

function sameIdList(a: string[], b: string[]): boolean {
  return [...a].sort().join('\0') === [...b].sort().join('\0')
}

/** Feed rows a profile save should persist. An unchanged plan writes nothing. */
export function feedPlanWrites(input: {
  animal: Horse
  lines: FeedLine[]
  feedings: AnimalFeeding[]
  taskIds: string[]
  deviceId: string
  now: string
  drafts: FeedDraft[]
  feedByTime: boolean
  allPicks: FeedingPick[] | null
  byTask: Record<string, FeedingPick[] | null>
  skippedTaskIds: string[]
}): { lines: FeedLine[]; feedings: AnimalFeeding[] } {
  const loaded = editorFeedSelection(input)
  const unchanged =
    Boolean(input.animal.feedByTime) === input.feedByTime &&
    sameIdList(input.skippedTaskIds, loaded.skippedTaskIds) &&
    pickSignature(input.allPicks) === pickSignature(loaded.allPicks) &&
    sameByTask(input.byTask, loaded.byTask) &&
    sameDraftList(input.drafts, loaded.drafts)
  if (unchanged) return { lines: [], feedings: [] }
  return {
    lines: planFeedSaves({
      horseId: input.animal.id,
      deviceId: input.deviceId,
      now: input.now,
      existing: input.lines,
      drafts: input.drafts,
    }),
    feedings: planFeedingPickRows({
      horseId: input.animal.id,
      deviceId: input.deviceId,
      now: input.now,
      existing: input.feedings,
      taskIds: input.taskIds,
      feedByTime: input.feedByTime,
      allPicks: input.feedByTime ? null : input.allPicks,
      byTask: input.feedByTime ? input.byTask : {},
      skippedTaskIds: input.feedByTime ? input.skippedTaskIds : [],
    }),
  }
}

function profileText(value: string | null | undefined): string {
  return (value ?? '').trim()
}

/** True when Save would store the same animal the phone already has. */
export function sameAnimalProfile(stored: Horse, next: Horse): boolean {
  return (
    stored.id === next.id &&
    stored.name === next.name &&
    (stored.type ?? 'horse') === (next.type ?? 'horse') &&
    profileText(stored.typeLabel) === profileText(next.typeLabel) &&
    (stored.flockCount ?? null) === (next.flockCount ?? null) &&
    stored.color === next.color &&
    stored.notes === next.notes &&
    Boolean(stored.archived) === Boolean(next.archived) &&
    profileText(stored.feed) === profileText(next.feed) &&
    Boolean(stored.feedByTime) === Boolean(next.feedByTime) &&
    profileText(stored.supplements) === profileText(next.supplements) &&
    profileText(stored.sitterNotes) === profileText(next.sitterNotes) &&
    profileText(stored.stall) === profileText(next.stall) &&
    profileText(stored.turnout) === profileText(next.turnout) &&
    profileText(stored.vetName) === profileText(next.vetName) &&
    profileText(stored.vetPhone) === profileText(next.vetPhone) &&
    profileText(stored.farrierName) === profileText(next.farrierName) &&
    profileText(stored.farrierPhone) === profileText(next.farrierPhone) &&
    profileText(stored.dentistName) === profileText(next.dentistName) &&
    profileText(stored.dentistPhone) === profileText(next.dentistPhone) &&
    (stored.pastureId ?? null) === (next.pastureId ?? null) &&
    (stored.photoDataUrl ?? null) === (next.photoDataUrl ?? null) &&
    (stored.photoPath ?? null) === (next.photoPath ?? null) &&
    (stored.deletedAt ?? null) === (next.deletedAt ?? null)
  )
}

/** Drop skipped times, but never leave the animal with no feeding. */
export function activeFeedingIds(taskIds: string[], skipped: string[]): string[] {
  const off = new Set(skipped)
  const active = taskIds.filter((id) => !off.has(id))
  if (active.length > 0) return active
  return taskIds.slice(0, 1)
}

export function skippedFeedingIds(taskIds: string[], skipped: string[]): string[] {
  const active = new Set(activeFeedingIds(taskIds, skipped))
  return taskIds.filter((id) => !active.has(id))
}

export function canRemoveAnimalFeeding(activeCount: number): boolean {
  return activeCount > 1
}

/** "Morning feed" becomes "Morning only" when that is the only time left. */
export function feedingCadenceLabel(titles: string[]): string | null {
  if (titles.length !== 1) return null
  const title = titles[0]?.trim() ?? ''
  if (!title) return 'Once a day'
  const word = title.replace(/\s+feed$/i, '').trim()
  return word ? `${word} only` : 'Once a day'
}

export function feedingSummary(tasks: Task[], items: { name: string; amount: string }[]): { id: string; title: string; time: string | null }[] {
  return tasks
    .filter((task) => !task.deletedAt && task.kind === 'feeding')
    .sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title))
    .map((task) => ({ id: task.id, title: task.title, time: task.time }))
    .filter(() => items.some((item) => item.name.trim()))
}
