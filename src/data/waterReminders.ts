import {
  canStartWaterOn,
  waterAnsweredAt,
  waterOffLine,
  waterOnReminderDraft,
  waterReminderDue,
  waterStillPending,
  type WaterReminderRow,
} from '../domain/water'
import { completeTask, listOutbox, loadSnapshot, queueWaterResolve, recordWaterFill, saveNotice, updateCompletion } from './db'
import { supabase } from './supabase'

const KEY = 'dyf-water-reminders'
const listeners = new Set<() => void>()

function readLocal(): WaterReminderRow[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as WaterReminderRow[]
    if (!Array.isArray(parsed)) return []
    return parsed.map((row) => ({ ...row, step: Number(row.step) || 1 }))
  } catch {
    return []
  }
}

function writeLocal(rows: WaterReminderRow[]): void {
  localStorage.setItem(KEY, JSON.stringify(rows))
  for (const fn of listeners) fn()
}

export function onWaterReminders(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function listWaterReminders(): WaterReminderRow[] {
  return readLocal()
}

export function saveWaterReminder(row: WaterReminderRow): void {
  const rows = readLocal().filter((item) => item.id !== row.id)
  rows.push(row)
  writeLocal(rows)
}

export function scheduleWaterReminder(input: {
  barnId: string
  userId: string
  taskId: string
  date: string
  now: Date
  step?: number
  startedBy?: string | null
  answeredBy?: string | null
}): WaterReminderRow {
  const row: WaterReminderRow = {
    id: crypto.randomUUID(),
    barnId: input.barnId,
    userId: input.userId,
    taskId: input.taskId,
    date: input.date,
    dueAt: waterReminderDue(input.now).toISOString(),
    step: input.step ?? 1,
    sentAt: null,
    answeredAt: null,
    deletedAt: null,
    startedAt: input.now.toISOString(),
    startedBy: input.startedBy?.trim() || null,
    answeredBy: null,
  }
  saveWaterReminder(row)
  void pushWaterReminder(row)
  return row
}

/** Start the hose now, as if someone already said the water is running. No chore is created. */
export function startWaterOn(input: {
  barnId: string
  userId: string
  date: string
  now: Date
  startedBy: string
}): WaterReminderRow | null {
  if (!canStartWaterOn(readLocal(), input.barnId)) return null
  const row = waterOnReminderDraft({
    id: crypto.randomUUID(),
    barnId: input.barnId,
    userId: input.userId,
    date: input.date,
    now: input.now,
    startedBy: input.startedBy,
  })
  saveWaterReminder(row)
  void pushWaterReminder(row)
  return row
}

export function pendingWaterReminder(taskId: string, date: string): WaterReminderRow | null {
  return readLocal().find((row) => row.taskId === taskId && row.date === date && waterStillPending(row)) ?? null
}

/** Read the start time first, then mark who turned it off. Does not delete the row. */
export async function markWaterAnswered(id: string, who: string, now = new Date()): Promise<{ body: string } | null> {
  const row = readLocal().find((item) => item.id === id)
  if (!row || !waterStillPending(row)) return null
  const stamp = now.toISOString()
  const startedAt = row.startedAt || null
  const startedBy = row.startedBy || null
  const dueAt = row.dueAt
  row.answeredAt = stamp
  row.answeredBy = who.trim() || 'Someone'
  saveWaterReminder(row)
  const snap = await loadSnapshot()
  const task = snap.tasks.find((item) => item.id === row.taskId)
  const body = waterOffLine({
    title: task?.title || 'Water troughs',
    startedAt,
    startedBy,
    dueAt,
    who: row.answeredBy,
    now,
    zone: snap.settings.timezone || 'America/New_York',
  })
  await queueWaterResolve({ id, barnId: row.barnId, taskId: row.taskId || null, body })
  void pushWaterReminder(row)
  return { body }
}

export async function resolveWaterOff(id: string, who: string, now = new Date()): Promise<void> {
  const row = readLocal().find((item) => item.id === id)
  if (!row || !waterStillPending(row)) return
  const taskId = row.taskId
  const date = row.date
  const barnId = row.barnId
  const marked = await markWaterAnswered(id, who, now)
  if (!marked) return
  if (!taskId) {
    await recordWaterFill({
      reminderId: id,
      date,
      note: marked.body,
      personName: who,
    })
    return
  }
  const snap = await loadSnapshot()
  const already = snap.completions.find((item) => !item.deletedAt && item.taskId === taskId && item.date === date)
  if (!already) {
    await completeTask(taskId, date, {
      horseIds: ['*'],
      waterFilled: false,
      stallsCleaned: false,
      chips: [],
      note: marked.body,
      personName: who,
    })
    return
  }
  await updateCompletion({ ...already, note: marked.body, personNameSnapshot: who })
  await saveNotice({
    id: `water-off:${id}`,
    barnId,
    kind: 'done',
    body: marked.body,
    taskId,
    createdAt: now.toISOString(),
    read: false,
  })
}

export function answerWaterReminder(id: string, _answer: 'yes' | 'no' | 'dismiss', now: Date): void {
  const rows = readLocal()
  const row = rows.find((item) => item.id === id)
  if (!row) return
  row.answeredAt = now.toISOString()
  saveWaterReminder(row)
  void supabase
    ?.from('water_reminders')
    .update({ answered_at: row.answeredAt })
    .eq('id', id)
    .then(() => undefined, () => undefined)
}

const cancelKeys = new Set<string>()

export function cancelWaterReminders(taskId: string, date: string, now = new Date()): void {
  const key = `${taskId}:${date}`
  if (cancelKeys.has(key)) return
  cancelKeys.add(key)
  const stamp = now.toISOString()
  for (const row of readLocal()) {
    if (row.taskId === taskId && row.date === date && !row.deletedAt && !row.answeredAt) {
      row.deletedAt = stamp
      saveWaterReminder(row)
    }
  }
  const sent = supabase?.rpc('cancel_water_reminders', { p_task_id: taskId, p_date: date })
  if (!sent) {
    cancelKeys.delete(key)
    return
  }
  void sent.then(
    () => cancelKeys.delete(key),
    () => cancelKeys.delete(key),
  )
}

/** Same row, next line, due later. Clears the send so it can go out again. */
export function advanceWaterReminder(id: string, step: number, dueAt: string): void {
  const rows = readLocal()
  const row = rows.find((item) => item.id === id)
  if (!row || row.deletedAt || row.answeredAt) return
  row.step = step
  row.dueAt = dueAt
  row.sentAt = null
  saveWaterReminder(row)
  void pushWaterReminder(row)
}

export function markWaterReminderSent(id: string, now: Date): boolean {
  const rows = readLocal()
  const row = rows.find((item) => item.id === id)
  if (!row || row.sentAt || row.deletedAt || row.answeredAt) return false
  row.sentAt = now.toISOString()
  saveWaterReminder(row)
  void supabase
    ?.from('water_reminders')
    .update({ sent_at: row.sentAt })
    .eq('id', id)
    .is('sent_at', null)
    .then(() => undefined, () => undefined)
  return true
}

export async function pullWaterReminders(userId: string): Promise<void> {
  if (!supabase) return
  const named = await supabase
    .from('water_reminders')
    .select('id, barn_id, user_id, task_id, occurrence_date, due_at, step, sent_at, answered_at, deleted_at, created_at, started_by, answered_by')
    .eq('user_id', userId)
  const query = named.error && /started_by|answered_by|created_at/i.test(named.error.message ?? '')
    ? await supabase
        .from('water_reminders')
        .select('id, barn_id, user_id, task_id, occurrence_date, due_at, step, sent_at, answered_at, deleted_at')
        .eq('user_id', userId)
    : named
  if (query.error || !query.data) return
  const data = query.data as Array<Record<string, unknown>>
  const pendingResolves = new Set(
    (await listOutbox()).filter((entry) => entry.entity === 'waterResolves').map((entry) => entry.entityId),
  )
  const local = readLocal()
  const byId = new Map(local.map((row) => [row.id, row]))
  for (const row of data) {
    const previous = byId.get(String(row.id))
    byId.set(String(row.id), {
      id: String(row.id),
      barnId: String(row.barn_id),
      userId: String(row.user_id),
      taskId: row.task_id ? String(row.task_id) : '',
      date: String(row.occurrence_date).slice(0, 10),
      dueAt: String(row.due_at),
      step: Number(row.step) || 1,
      sentAt: row.sent_at ? String(row.sent_at) : null,
      answeredAt: waterAnsweredAt({
        localAnsweredAt: previous?.answeredAt ?? null,
        serverAnsweredAt: row.answered_at ? String(row.answered_at) : null,
        resolvePending: pendingResolves.has(String(row.id)),
      }),
      deletedAt: row.deleted_at ? String(row.deleted_at) : null,
      startedAt: row.created_at ? String(row.created_at) : previous?.startedAt ?? null,
      startedBy: row.started_by ? String(row.started_by) : previous?.startedBy ?? null,
      answeredBy: row.answered_by ? String(row.answered_by) : previous?.answeredBy ?? null,
    })
  }
  writeLocal([...byId.values()])
}

export async function pullBarnWaterReminders(barnId: string): Promise<void> {
  if (!supabase) return
  const since = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString()
  const withName = await supabase
    .from('water_reminders')
    .select('id, barn_id, user_id, task_id, occurrence_date, due_at, step, sent_at, answered_at, deleted_at, created_at, started_by, answered_by')
    .eq('barn_id', barnId)
    .is('deleted_at', null)
    .gte('created_at', since)
  const named = withName.error && /answered_by/i.test(withName.error.message ?? '')
    ? await supabase
        .from('water_reminders')
        .select('id, barn_id, user_id, task_id, occurrence_date, due_at, step, sent_at, answered_at, deleted_at, created_at, started_by')
        .eq('barn_id', barnId)
        .is('deleted_at', null)
        .gte('created_at', since)
    : withName
  const query = named.error && /started_by|answered_by/i.test(named.error.message ?? '')
    ? await supabase
        .from('water_reminders')
        .select('id, barn_id, user_id, task_id, occurrence_date, due_at, step, sent_at, answered_at, deleted_at, created_at')
        .eq('barn_id', barnId)
        .is('deleted_at', null)
        .gte('created_at', since)
    : withName
  if (query.error || !query.data) return
  const pendingResolves = new Set(
    (await listOutbox()).filter((entry) => entry.entity === 'waterResolves').map((entry) => entry.entityId),
  )
  const local = readLocal()
  const byId = new Map(local.map((row) => [row.id, row]))
  for (const row of query.data as Array<Record<string, unknown>>) {
    const id = String(row.id)
    const previous = byId.get(id)
    byId.set(id, {
      id,
      barnId: String(row.barn_id),
      userId: String(row.user_id),
      taskId: row.task_id ? String(row.task_id) : '',
      date: String(row.occurrence_date).slice(0, 10),
      dueAt: String(row.due_at),
      step: Number(row.step) || 1,
      sentAt: row.sent_at ? String(row.sent_at) : null,
      answeredAt: waterAnsweredAt({
        localAnsweredAt: previous?.answeredAt ?? null,
        serverAnsweredAt: row.answered_at ? String(row.answered_at) : null,
        resolvePending: pendingResolves.has(String(row.id)),
      }),
      deletedAt: row.deleted_at ? String(row.deleted_at) : null,
      startedAt: row.created_at ? String(row.created_at) : previous?.startedAt ?? null,
      startedBy: row.started_by ? String(row.started_by) : previous?.startedBy ?? null,
      answeredBy: row.answered_by ? String(row.answered_by) : previous?.answeredBy ?? null,
    })
  }
  writeLocal([...byId.values()])
}

async function pushWaterReminder(row: WaterReminderRow): Promise<void> {
  if (!supabase) return
  const latest = readLocal().find((item) => item.id === row.id) ?? row
  const saved = await supabase.from('water_reminders').upsert(waterReminderPayload(latest, true))
  if (saved.error && /answered_by|started_by/i.test(saved.error.message ?? '')) {
    await supabase.from('water_reminders').upsert(waterReminderPayload(latest, false))
  }
  const after = readLocal().find((item) => item.id === row.id)
  if (after?.answeredAt && after.answeredAt !== latest.answeredAt) {
    await supabase.from('water_reminders').update({ answered_at: after.answeredAt }).eq('id', row.id)
  }
}

function waterReminderPayload(row: WaterReminderRow, includeName: boolean) {
  return {
    id: row.id,
    barn_id: row.barnId,
    user_id: row.userId,
    task_id: row.taskId || null,
    occurrence_date: row.date,
    due_at: row.dueAt,
    step: row.step || 1,
    sent_at: row.sentAt,
    answered_at: row.answeredAt,
    deleted_at: row.deletedAt,
    ...(includeName && row.startedBy ? { started_by: row.startedBy } : {}),
    ...(includeName && row.answeredBy ? { answered_by: row.answeredBy } : {}),
  }
}
