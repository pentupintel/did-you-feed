import { pushTargets } from './pushTargets'
import type { Task } from './types'

/** Manual care chores. Nothing adds these on its own. Only a water trough chore asks about the hose. */
export const WATER_BUCKET = 'Water bucket'
export const WATER_TROUGH = 'Water trough'
/** Older chores were saved with these names. Leave those titles as they are. */
const WATER_BUCKET_TITLES = ['water bucket', 'water buckets']
const WATER_TROUGH_TITLES = ['water trough', 'water troughs']
export const WATER_CHORES = [WATER_BUCKET, WATER_TROUGH] as const
export const WATER_QUESTION = 'Did you turn the water off?'
export const WATER_REMINDER_MS = 15 * 60 * 1000
/** Follow-ups after the first No. Step 4 repeats until Yes. */
export const WATER_FOLLOWUPS = [
  'Is the water still running?',
  'Did you turn the water off??',
  'Is the water STILL on?!',
  'The trough is overflowing! Go turn the water off! 🌊',
] as const
export const WATER_FOLLOWUP_CAP = WATER_FOLLOWUPS.length

export function normalizeChoreTitle(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function isWaterTroughsTitle(title: string): boolean {
  return WATER_TROUGH_TITLES.includes(normalizeChoreTitle(title))
}

/** A renamed trough still asks about the hose when its chore type was set. Old rows fall back to the title. */
export function isWaterTroughTask(task: { title?: string | null; choreType?: string | null }): boolean {
  if ((task.choreType ?? '').toLowerCase() === 'water_trough') return true
  return isWaterTroughsTitle(task.title ?? '')
}

/** A finished trough chore ends the hose reminder. A finished feeding does not. */
export function waterReminderBlockedByCompletion(title: string, completed: boolean, choreType?: string | null): boolean {
  return completed && isWaterTroughTask({ title, choreType })
}

/** Titles this barn does not already have, including ones that were removed. A saved plural name still counts. */
export function missingWaterChoreTitles(tasks: { title: string }[]): string[] {
  const have = new Set(tasks.map((task) => normalizeChoreTitle(task.title)))
  const missing: string[] = []
  if (!WATER_BUCKET_TITLES.some((title) => have.has(title))) missing.push(WATER_BUCKET)
  if (!WATER_TROUGH_TITLES.some((title) => have.has(title))) missing.push(WATER_TROUGH)
  return missing
}

export function waterReminderDue(from: Date): Date {
  return new Date(from.getTime() + WATER_REMINDER_MS)
}

export type WaterAnswer = 'yes' | 'no' | 'dismiss'

/** Yes finishes the chore. No asks again in 15 minutes. Closing does neither. */
export function waterAnswerEffect(
  answer: WaterAnswer,
  now: Date,
  currentStep: number | null = null,
): { complete: boolean; schedule: boolean; dueAt: string | null; step: number | null } {
  if (answer === 'yes') return { complete: true, schedule: false, dueAt: null, step: null }
  if (answer === 'no') {
    const step = currentStep == null ? 1 : nextWaterStep(currentStep)
    return { complete: false, schedule: true, dueAt: waterReminderDue(now).toISOString(), step }
  }
  return { complete: false, schedule: false, dueAt: null, step: null }
}

/** Step 1 is the first follow-up. Past the last line, that line repeats. */
export function waterFollowupText(step: number): string {
  const index = Math.min(Math.max(Math.floor(step) || 1, 1), WATER_FOLLOWUP_CAP) - 1
  return WATER_FOLLOWUPS[index]
}

/** Steps 1–3 stay with the person who started the water. Step 4 and later go to the whole barn. */
export function waterAlertsTheBarn(step: number): boolean {
  return (Math.floor(step) || 1) >= WATER_FOLLOWUP_CAP
}

export function waterBarnNotice(input: {
  taskTitle: string
  startedLabel: string
  startedBy: string
  fromChore?: boolean
}): string {
  const when = input.startedLabel.trim() || 'earlier'
  const who = input.startedBy.trim() || 'Someone'
  const place = input.taskTitle.trim()
  if (input.fromChore && place) {
    return `The water's still running at ${place}. ${who} turned it on at ${when}. Can someone turn it off?`
  }
  return `The water's still running. ${who} turned it on at ${when}. Can someone turn it off?`
}

export function waterPushBody(input: {
  step: number
  taskTitle: string
  startedLabel: string
  startedBy: string
  fromChore?: boolean
}): string {
  if (waterAlertsTheBarn(input.step)) return waterBarnNotice(input)
  return waterFollowupText(input.step)
}

/** Clock time in the barn's zone. A missing stamp stays a plain word. */
export function waterStartedLabel(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return 'earlier'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'earlier'
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || 'America/New_York',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date)
  } catch {
    return 'earlier'
  }
}

/** One phone, one push. Step 4 includes the person who started it. */
export function waterPushRecipients<T extends { barnId: string; endpoint: string; userId?: string | null }>(
  subs: T[],
  input: { barnId: string; userId: string; step: number },
): T[] {
  const inBarn = subs.filter((sub) => sub.barnId === input.barnId && sub.endpoint)
  const pool = waterAlertsTheBarn(input.step) ? inBarn : inBarn.filter((sub) => sub.userId === input.userId)
  return pushTargets(pool)
}

export function nextWaterStep(step: number): number {
  if (step >= WATER_FOLLOWUP_CAP) return WATER_FOLLOWUP_CAP
  return Math.max(Math.floor(step) || 0, 0) + 1
}

export interface WaterReminderRow {
  id: string
  barnId: string
  userId: string
  taskId: string
  date: string
  dueAt: string
  step: number
  sentAt: string | null
  answeredAt: string | null
  deletedAt: string | null
  startedAt?: string | null
  startedBy?: string | null
  answeredBy?: string | null
}

/** A sent reminder nobody answered is ready for the next line 15 minutes after it went out. */
export function waterUnansweredAdvance(
  reminder: WaterReminderRow,
  now: Date,
): { step: number; dueAt: string } | null {
  if (reminder.deletedAt || reminder.answeredAt || !reminder.sentAt) return null
  const sent = new Date(reminder.sentAt).getTime()
  if (!Number.isFinite(sent) || now.getTime() - sent < WATER_REMINDER_MS) return null
  return { step: nextWaterStep(reminder.step), dueAt: new Date(sent + WATER_REMINDER_MS).toISOString() }
}

/** A push is due once, and only if the troughs are still not done. */
export function waterPushDue(input: { reminder: WaterReminderRow; now: Date; completed: boolean }): boolean {
  const reminder = input.reminder
  if (reminder.deletedAt || reminder.sentAt || reminder.answeredAt) return false
  if (input.completed) return false
  return new Date(reminder.dueAt).getTime() <= input.now.getTime()
}

export function waterOpenPath(reminderId: string): string {
  return `/?water=${encodeURIComponent(reminderId)}#/today`
}

/** One alert per step. Step 4 repeats still renotify on the same tag. */
export function waterPushTag(reminderId: string, step: number): string {
  const n = Math.max(1, Math.floor(step) || 1)
  return `water:${reminderId}:step-${n}`
}

/** A dismissed card stays closed until a later follow-up step is due. */
export function waterPromptStillDismissed(dismissedStep: number | undefined, currentStep: number): boolean {
  if (dismissedStep == null) return false
  return (Math.floor(currentStep) || 1) <= (Math.floor(dismissedStep) || 1)
}

export function waterFillingLine(startedBy: string, startedAtLabel: string): string {
  return `Water still filling — started ${startedAtLabel} by ${startedBy}`
}

/** The Today banner while a hose is on. */
export function waterOnBanner(startedBy: string, startedAtLabel: string): string {
  const who = startedBy.trim() || 'Someone'
  const when = startedAtLabel.trim() || 'just now'
  return `Water is on, started ${when} by ${who}`
}

/** Water on is a reminder with no chore behind it. */
export function isManualWaterRun(row: { taskId?: string | null }): boolean {
  return !row.taskId
}

/** A prompt-only chore. It is never saved. Water on has no task row. */
export function waterOnPromptTask(date: string): Task {
  const stamp = '1970-01-01T00:00:00.000Z'
  return {
    id: '',
    title: WATER_TROUGH,
    kind: 'care',
    horseIds: [],
    time: null,
    startDate: date,
    repeat: { type: 'once' },
    pinToTodayOn: null,
    showOnCalendar: false,
    alerts: false,
    medDays: null,
    dose: null,
    notes: '',
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: '',
  }
}

/** A second tap must not start another hose while one from Water on is still running. */
export function canStartWaterOn<T extends { barnId: string; taskId?: string | null; answeredAt?: string | null; deletedAt?: string | null }>(
  rows: T[],
  barnId: string,
): boolean {
  return !rows.some((row) => row.barnId === barnId && isManualWaterRun(row) && waterStillPending(row))
}

/** The row Water on writes. Due in 15 minutes, step 1, no task. */
export function waterOnReminderDraft(input: {
  id: string
  barnId: string
  userId: string
  date: string
  now: Date
  startedBy: string
}): WaterReminderRow {
  return {
    id: input.id,
    barnId: input.barnId,
    userId: input.userId,
    taskId: '',
    date: input.date,
    dueAt: waterReminderDue(input.now).toISOString(),
    step: 1,
    sentAt: null,
    answeredAt: null,
    deletedAt: null,
    startedAt: input.now.toISOString(),
    startedBy: input.startedBy.trim() || null,
    answeredBy: null,
  }
}

/**
 * A finished trough chore cancels that chore's reminder.
 * A Water on run has no chore, so another completion must not cancel it.
 */
export function waterReminderCancelledByCompletion(input: {
  taskId: string
  barnId: string
  date: string
  completions: { barnId: string; taskId: string | null; date: string; deletedAt?: string | null }[]
}): boolean {
  if (!input.taskId) return false
  return input.completions.some(
    (item) =>
      !item.deletedAt &&
      item.barnId === input.barnId &&
      item.taskId === input.taskId &&
      item.date.slice(0, 10) === input.date,
  )
}

export function waterOffActivity(who: string, when: string): string {
  return `${who} turned the water off (${when})`
}

/** The finished card and the activity line. Times are already in the barn's zone. */
export function waterFinishedLine(input: {
  title: string
  onLabel: string
  onBy: string
  offLabel: string
  offBy: string
}): string {
  const title = input.title.trim() || 'Water troughs'
  const onBy = input.onBy.trim() || 'Someone'
  const offBy = input.offBy.trim() || 'Someone'
  const on = input.onLabel.trim() || 'earlier'
  const off = input.offLabel.trim() || 'later'
  return `${title}: on ${on} by ${onBy}, off ${off} by ${offBy}`
}

export function isWaterFinishedLine(text: string): boolean {
  return /: on .+ by .+ off .+ by /.test(text)
}

export function waterStillPending(row: { answeredAt?: string | null; deletedAt?: string | null }): boolean {
  return !row.answeredAt && !row.deletedAt
}

/** The Today banner is only for hoses that are on. A finished fill stays in Done. */
export function waterBannerRows<T extends { answeredAt?: string | null; deletedAt?: string | null }>(rows: T[]): T[] {
  return rows.filter(waterStillPending)
}

/** The on/off line for a hose that was left running and then turned off. */
export function waterOffLine(input: {
  title: string
  startedAt: string | null
  startedBy: string | null
  dueAt: string
  who: string
  now: Date
  zone: string
}): string {
  return waterFinishedLine({
    title: input.title,
    onLabel: waterStartedLabel(input.startedAt || input.dueAt, input.zone),
    onBy: input.startedBy?.trim() || 'Someone',
    offLabel: waterStartedLabel(input.now.toISOString(), input.zone),
    offBy: input.who.trim() || 'Someone',
  })
}

/** Auto-open only a reminder that is due, unsent, and not just closed. */
export function shouldAutoOpenWaterPrompt(
  row: { id: string; deletedAt?: string | null; answeredAt?: string | null; sentAt?: string | null; dueAt: string },
  dismissed: ReadonlySet<string>,
  now: Date,
): boolean {
  if (dismissed.has(row.id)) return false
  if (row.deletedAt || row.answeredAt || row.sentAt) return false
  const due = new Date(row.dueAt).getTime()
  return Number.isFinite(due) && due <= now.getTime()
}

/** A pending Water's off wins over a server row that has not recorded it yet. */
export function waterAnsweredAt(input: {
  localAnsweredAt: string | null
  serverAnsweredAt: string | null
  resolvePending: boolean
}): string | null {
  if (input.resolvePending && input.localAnsweredAt) return input.localAnsweredAt
  return input.serverAnsweredAt
}
