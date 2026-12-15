import { gotFeedNoticeLine, planGotFeed, type GotFeedPick } from '../domain/gotFeed'
import { lowFeedTaskTitle, openLowFeedTask, type LowFeedKind } from '../domain/lowFeedTask'
import type { AnimalType } from '../domain/types'
import { completeTask, loadSnapshot, queueLowFeedClear, saveNotice, updateCompletion } from './db'
import { dropLowFeeds, openLowFeeds } from './lowFeed'

function kindOf(type: AnimalType | undefined): LowFeedKind {
  if (type === 'pig' || type === 'chicken' || type === 'cow' || type === 'donkey') return type
  return 'horse'
}

/** Got round bale. Completes the open Need round bale chore. A second tap does not add a second check-off. */
export async function recordGotRoundBale(input: { who: string; date: string; taskId: string | null }): Promise<void> {
  const snap = await loadSnapshot()
  const title = lowFeedTaskTitle('round_bale').toLowerCase()
  const opened = input.taskId ? snap.tasks.find((task) => task.id === input.taskId && !task.deletedAt) : undefined
  const task =
    opened && opened.title.trim().toLowerCase() === title ? opened : openLowFeedTask(snap.tasks, 'round_bale', snap.completions)
  if (!task) return
  if (snap.completions.some((row) => !row.deletedAt && row.taskId === task.id)) return
  await completeTask(task.id, input.date, {
    horseIds: [],
    waterFilled: false,
    stallsCleaned: false,
    chips: [],
    note: '',
    personName: input.who,
  })
}

/** Checking off the chore and tapping Got feed both land here. A second tap does not add a second check-off. */
export async function recordGotFeed(input: {
  who: string
  date: string
  taskId: string | null
  kind: LowFeedKind | null
  selected: GotFeedPick[]
}): Promise<void> {
  const snap = await loadSnapshot()
  const plan = planGotFeed({ reports: openLowFeeds(), selected: input.selected })
  if (input.selected.length === 0) return
  const cleared = new Set(plan.clearReportIds)
  // A partial pickup leaves the chore and its reminder open.
  const ready = input.selected.filter((line) => cleared.has(line.reportId))
  const groups = new Map<LowFeedKind, { ids: string[]; names: string[]; feeds: string[] }>()
  for (const line of ready) {
    const animal = snap.horses.find((horse) => horse.id === line.horseId)
    const kind = input.kind ?? kindOf(animal?.type)
    const group = groups.get(kind) ?? { ids: [], names: [], feeds: [] }
    if (line.horseId && !group.ids.includes(line.horseId)) {
      group.ids.push(line.horseId)
      group.names.push(line.horseName.trim() || animal?.name || 'Horse')
    }
    const feed = line.label.trim()
    if (feed && !group.feeds.some((item) => item.toLowerCase() === feed.toLowerCase())) group.feeds.push(feed)
    groups.set(kind, group)
  }
  const now = new Date().toISOString()
  for (const [kind, group] of groups) {
    const title = `low on ${kind} feed`
    const opened = input.taskId ? snap.tasks.find((task) => task.id === input.taskId && !task.deletedAt) : undefined
    const named = snap.tasks.filter((task) => !task.deletedAt && task.title.trim().toLowerCase() === title)
    const task =
      opened && opened.title.trim().toLowerCase() === title
        ? opened
        : openLowFeedTask(snap.tasks, kind, snap.completions) ?? named[named.length - 1]
    if (!task) continue
    const existing = snap.completions.find((row) => !row.deletedAt && row.taskId === task.id && row.date === input.date)
    if (!existing) {
      await completeTask(task.id, input.date, {
        horseIds: group.ids,
        waterFilled: false,
        stallsCleaned: false,
        chips: group.feeds,
        note: '',
        personName: input.who,
      })
      continue
    }
    const names = existing.horseNamesSnapshot.filter((name) => name && name !== 'Whole barn' && name !== 'All horses')
    for (const name of group.names) if (name && !names.includes(name)) names.push(name)
    const chips = [...existing.chips]
    for (const feed of group.feeds) if (!chips.some((item) => item.toLowerCase() === feed.toLowerCase())) chips.push(feed)
    const same = names.join('|') === existing.horseNamesSnapshot.join('|') && chips.join('|') === existing.chips.join('|')
    if (same) continue
    await updateCompletion({
      ...existing,
      horseIds: [...new Set([...existing.horseIds.filter((id) => id !== '*'), ...group.ids])],
      horseNamesSnapshot: names,
      chips,
      personNameSnapshot: input.who || existing.personNameSnapshot,
    })
    await saveNotice({
      id: crypto.randomUUID(),
      barnId: snap.settings.barnId ?? null,
      kind: 'done',
      body: gotFeedNoticeLine({ who: input.who, animals: group.names, feeds: group.feeds }),
      taskId: task.id,
      createdAt: now,
      read: false,
    })
  }
  if (plan.clearReportIds.length > 0) {
    dropLowFeeds(plan.clearReportIds)
    for (const id of plan.clearReportIds) await queueLowFeedClear(id)
  }
}
