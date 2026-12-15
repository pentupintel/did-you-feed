import { firstName, lowFeedAllowed } from './lowFeed'
import { pushTargets } from './pushTargets'
import type { AnimalType, Task } from './types'

/** The first five are animal feed types. 'round_bale' is the barn's Need round bale button. It is not an animal type. */
export const LOW_FEED_KINDS = ['horse', 'cow', 'donkey', 'pig', 'chicken', 'round_bale'] as const
export type LowFeedKind = (typeof LOW_FEED_KINDS)[number]
export const LOW_FEED_NUDGE_MS = 24 * 60 * 60 * 1000

export function lowFeedTaskTitle(kind: LowFeedKind): string {
  if (kind === 'round_bale') return 'Need round bale'
  if (kind === 'horse') return 'Low on horse feed'
  if (kind === 'cow') return 'Low on cow feed'
  if (kind === 'donkey') return 'Low on donkey feed'
  if (kind === 'pig') return 'Low on pig feed'
  return 'Low on chicken feed'
}

export function readLowFeedKind(value: unknown): LowFeedKind | null {
  return (LOW_FEED_KINDS as readonly string[]).includes(String(value)) ? (value as LowFeedKind) : null
}

/** A new task alerts the barn now. An open task, or a push inside 30 minutes, does not. */
export function immediateLowFeedPush(input: {
  created: boolean
  kind: LowFeedKind
  reporterName?: string | null
  lastPushedAt: string | null
  now: Date
  /** Need round bale only: the filled-in fields, as one line. Added after the Reported by part. */
  answersText?: string
}): { push: boolean; title: string; body: string } {
  const title = lowFeedTaskTitle(input.kind)
  const name = input.reporterName?.trim() ? firstName(input.reporterName) : ''
  const lead = name ? `Reported by ${name}` : input.kind === 'round_bale' ? 'Round bale needed' : 'Feed is low'
  const extra = input.kind === 'round_bale' ? (input.answersText ?? '').trim() : ''
  const body = extra ? `${lead} · ${extra}` : lead
  if (!input.created || !lowFeedAllowed(input.lastPushedAt, input.now)) return { push: false, title, body }
  return { push: true, title, body }
}

export function lowFeedKindFromTitle(title: string): LowFeedKind | null {
  const clean = title.trim().toLowerCase()
  for (const kind of LOW_FEED_KINDS) {
    if (clean === lowFeedTaskTitle(kind).toLowerCase()) return kind
  }
  return null
}

export function lowFeedKindLabel(kind: LowFeedKind): string {
  if (kind === 'round_bale') return 'Round bale'
  if (kind === 'horse') return 'Horses'
  if (kind === 'pig') return 'Pigs'
  return 'Chickens'
}

export const LOW_FEED_NOTE = 'low on feed'

export function noteRequestsLowFeed(labels: string[]): boolean {
  return labels.some((label) => label.trim().toLowerCase() === LOW_FEED_NOTE)
}

/** Chips written on the check-off. A chosen Low on feed note is kept. */
export function completionChips(labels: string[]): string[] {
  const chips: string[] = []
  for (const label of labels) {
    const clean = label.trim()
    if (!clean) continue
    if (chips.some((item) => item.toLowerCase() === clean.toLowerCase())) continue
    chips.push(clean)
  }
  return chips
}

/**
 * The Low on feed note uses the same type choice as the Low feed button.
 * One animal type is marked immediately. More than one waits for a pick.
 * Cancelling that pick is a separate step and does not mark anything.
 */
export function lowFeedNotePlan(input: {
  labels: string[]
  kinds: LowFeedKind[]
  chosen: LowFeedKind | null
}): { step: 'skip' } | { step: 'choose'; kinds: LowFeedKind[] } | { step: 'mark'; kind: LowFeedKind } {
  if (!noteRequestsLowFeed(input.labels)) return { step: 'skip' }
  const plan = lowFeedButtonPlan(input.kinds)
  if (plan.mode === 'direct') return { step: 'mark', kind: plan.kind }
  if (input.chosen && plan.kinds.includes(input.chosen)) return { step: 'mark', kind: input.chosen }
  return { step: 'choose', kinds: plan.kinds }
}

/** One feed type is marked directly. More than one asks which. No animals still means horses. */
export function lowFeedButtonPlan(kinds: LowFeedKind[]): { mode: 'direct'; kind: LowFeedKind } | { mode: 'choose'; kinds: LowFeedKind[] } {
  const list = kinds.length > 0 ? kinds : (['horse'] as LowFeedKind[])
  if (list.length === 1) return { mode: 'direct', kind: list[0] }
  return { mode: 'choose', kinds: list }
}

export function lowFeedButtonOn(
  tasks: Task[],
  kinds: LowFeedKind[],
  completions: { taskId: string; deletedAt?: string | null }[] = [],
): boolean {
  const list = kinds.length > 0 ? kinds : (['horse'] as LowFeedKind[])
  return list.some((kind) => Boolean(openLowFeedTask(tasks, kind, completions)))
}

export function barnFeedKinds(animals: { type?: AnimalType | null; deletedAt?: string | null; archived?: boolean }[]): LowFeedKind[] {
  const found = new Set<LowFeedKind>()
  for (const animal of animals) {
    if (animal.deletedAt || animal.archived) continue
    const type = animal.type ?? 'horse'
    if (type === 'horse' || type === 'cow' || type === 'donkey' || type === 'pig' || type === 'chicken') found.add(type)
  }
  return LOW_FEED_KINDS.filter((kind) => found.has(kind))
}

export function lowFeedTaskCompleted(
  taskId: string,
  completions: { taskId: string; deletedAt?: string | null }[],
): boolean {
  return completions.some((item) => item.taskId === taskId && !item.deletedAt)
}

/** An open low-feed task has no completion. A finished one stays finished. */
export function openLowFeedTask(
  tasks: Task[],
  kind: LowFeedKind,
  completions: { taskId: string; deletedAt?: string | null }[] = [],
): Task | undefined {
  const title = lowFeedTaskTitle(kind).toLowerCase()
  return tasks.find(
    (task) =>
      !task.deletedAt &&
      task.title.trim().toLowerCase() === title &&
      !lowFeedTaskCompleted(task.id, completions),
  )
}

export function lowFeedNudgeRecipients<T extends { barnId: string; endpoint: string; userId?: string | null }>(
  subs: T[],
  barnId: string,
): T[] {
  return pushTargets(subs.filter((sub) => sub.barnId === barnId))
}

export function planLowFeedToggle(input: {
  tasks: Task[]
  kind: LowFeedKind
  on: boolean
  today: string
  now: string
  deviceId: string
  id: string
  completions?: { taskId: string; deletedAt?: string | null }[]
}): { save: Task | null; deleteId: string | null } {
  const open = openLowFeedTask(input.tasks, input.kind, input.completions ?? [])
  if (!input.on) return { save: null, deleteId: open?.id ?? null }
  if (open) return { save: null, deleteId: null }
  const task: Task = {
    id: input.id,
    title: lowFeedTaskTitle(input.kind),
    kind: 'care',
    horseIds: [],
    time: null,
    startDate: input.today,
    repeat: { type: 'once' },
    pinToTodayOn: null,
    showOnCalendar: false,
    alerts: true,
    medDays: null,
    dose: null,
    notes: '',
    createdAt: input.now,
    updatedAt: input.now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: input.deviceId,
  }
  return { save: task, deleteId: null }
}

/** First nudge is 24 hours after the task was created, then every 24 hours until it is done. */
export function lowFeedNudgeDue(input: {
  title: string
  createdAt: string
  lastNudgedAt: string | null
  deletedAt: string | null
  completed: boolean
  paused: boolean
  now: Date
}): boolean {
  if (input.paused || input.deletedAt || input.completed) return false
  if (!lowFeedKindFromTitle(input.title)) return false
  const anchor = input.lastNudgedAt ?? input.createdAt
  const then = new Date(anchor).getTime()
  if (!Number.isFinite(then)) return false
  return input.now.getTime() - then >= LOW_FEED_NUDGE_MS
}
