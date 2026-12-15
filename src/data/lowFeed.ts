import { formatClock, localDate } from '../domain/dates'
import { firstName, latestFeedingCompletionId, lowFeedPicksFrom, lowFeedPushText, lowFeedReportIds, lowFeedSentMessage, mergeLowFeedPull, type LowFeedPick } from '../domain/lowFeed'
import { planLowFeedToggle, type LowFeedKind } from '../domain/lowFeedTask'
import { ROUND_BALE_ALREADY, ROUND_BALE_SENT, roundBaleAnswersText, roundBaleIsOpen, type RoundBaleAnswer } from '../domain/roundBale'
import type { Snapshot, Task } from '../domain/types'
import { listOutbox, newId, queueLowFeedReport } from './db'
import { supabase } from './supabase'

export interface LowFeedReport {
  id: string
  reporterName: string
  createdAt: string
  body: string
  picks: LowFeedPick[]
  clearedAt: string | null
}

const KEY = 'dyf-low-feed'
const listeners = new Set<() => void>()

function normalizeReport(value: unknown): LowFeedReport | null {
  if (!value || typeof value !== 'object') return null
  const parsed = value as LowFeedReport
  if (typeof parsed.id !== 'string' || parsed.clearedAt) return null
  return {
    id: parsed.id,
    reporterName: typeof parsed.reporterName === 'string' ? parsed.reporterName : 'Someone',
    createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
    body: typeof parsed.body === 'string' ? parsed.body : '',
    picks: lowFeedPicksFrom(parsed.picks),
    clearedAt: null,
  }
}

function readAll(): LowFeedReport[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { reports?: unknown }).reports)
        ? (parsed as { reports: unknown[] }).reports
        : [parsed]
    const out: LowFeedReport[] = []
    for (const item of list) {
      const report = normalizeReport(item)
      if (report && !out.some((row) => row.id === report.id)) out.push(report)
    }
    return out
  } catch {
    return []
  }
}

function writeAll(reports: LowFeedReport[]): void {
  const open = reports.filter((report) => !report.clearedAt)
  if (open.length === 0) localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, JSON.stringify(open))
  for (const fn of listeners) fn()
}

function write(report: LowFeedReport | null): void {
  if (!report || report.clearedAt) {
    writeAll(readAll().filter((row) => row.id !== report?.id))
    return
  }
  const rest = readAll().filter((row) => row.id !== report.id)
  writeAll([...rest, report])
}

export function openLowFeeds(): LowFeedReport[] {
  return readAll()
}

export function dropLowFeeds(ids: string[]): void {
  const drop = new Set(ids)
  writeAll(readAll().filter((report) => !drop.has(report.id)))
}

export function currentLowFeed(): LowFeedReport | null {
  return readAll()[0] ?? null
}

export function onLowFeed(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function lowFeedBanner(report: LowFeedReport): string {
  return `Feed is low, reported by ${firstName(report.reporterName)} at ${formatClock(report.createdAt)}`
}

/** Tell the barn now. Called only after a new low-feed task is saved. Does not send when there is no barn. */
export async function alertLowFeedKind(kind: LowFeedKind, barnId: string | null): Promise<void> {
  if (!supabase || !barnId) return
  await supabase.functions.invoke('low-feed', { body: { kind, barnId } })
}

/** Save the low-feed chore locally, show the banner, and queue the push. */
export async function sendLowFeed(input: {
  snap: Snapshot
  kind: LowFeedKind
  picks: LowFeedPick[]
  saveTask: (task: Task) => Promise<void>
  completionId?: string | null
}): Promise<string> {
  const next = planLowFeedToggle({
    tasks: input.snap.tasks,
    kind: input.kind,
    on: true,
    today: localDate(),
    now: new Date().toISOString(),
    deviceId: input.snap.settings.deviceId,
    id: newId(),
    completions: input.snap.completions,
  })
  if (next.save) await input.saveTask(next.save)
  const message = lowFeedSentMessage(input.picks)
  const ids = lowFeedReportIds(crypto.randomUUID())
  write({
    id: ids.bannerId,
    reporterName: 'You',
    createdAt: new Date().toISOString(),
    body: lowFeedPushText(input.picks),
    picks: input.picks,
    clearedAt: null,
  })
  const barnId = input.snap.settings.barnId ?? null
  if (barnId) {
    await queueLowFeedReport({
      barnId,
      kind: input.kind,
      picks: input.picks,
      completionId: input.completionId ?? latestFeedingCompletionId(input.snap.completions, localDate()),
      reportId: ids.queuedReportId,
    })
  }
  return message
}

/**
 * Need round bale. Same path as Low feed: the chore is saved, then one report is queued for the barn.
 * There are no animals or feed lines to pick, so no banner is kept (a banner is only for picked lines).
 * A second tap while the chore is still open adds nothing and sends nothing.
 */
export async function sendRoundBale(input: {
  snap: Snapshot
  saveTask: (task: Task) => Promise<void>
  /** What the sheet collected. Empty when the barn has no fields or the person skipped. */
  answers?: RoundBaleAnswer[]
}): Promise<string> {
  const answers = input.answers ?? []
  if (roundBaleIsOpen(input.snap.tasks, input.snap.completions)) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dyf-toast', { detail: { message: ROUND_BALE_ALREADY, ms: 4000 } }))
    }
    return ROUND_BALE_ALREADY
  }
  const next = planLowFeedToggle({
    tasks: input.snap.tasks,
    kind: 'round_bale',
    on: true,
    today: localDate(),
    now: new Date().toISOString(),
    deviceId: input.snap.settings.deviceId,
    id: newId(),
    completions: input.snap.completions,
  })
  // The answers ride on the chore (its notes) so every phone's Today and bell can show them.
  if (next.save) await input.saveTask(answers.length > 0 ? { ...next.save, notes: roundBaleAnswersText(answers) } : next.save)
  const barnId = input.snap.settings.barnId ?? null
  if (barnId) {
    await queueLowFeedReport({
      barnId,
      kind: 'round_bale',
      picks: [],
      answers,
      completionId: null,
      reportId: lowFeedReportIds(crypto.randomUUID()).queuedReportId,
    })
  }
  return ROUND_BALE_SENT
}

export async function reportLowFeed(completionId: string, picks: LowFeedPick[]): Promise<void> {
  if (!supabase || picks.length === 0) return
  const { data, error } = await supabase.functions.invoke('low-feed', {
    body: {
      completionId,
      picks: picks.map((pick) => ({ horseId: pick.horseId, lineId: pick.lineId, label: pick.label })),
    },
  })
  if (error || !data || typeof data !== 'object' || !('id' in data)) return
  const row = data as { id?: unknown; reporterName?: unknown; createdAt?: unknown; body?: unknown; picks?: unknown }
  if (typeof row.id !== 'string') return
  const savedPicks = lowFeedPicksFrom(row.picks)
  write({
    id: row.id,
    reporterName: typeof row.reporterName === 'string' ? row.reporterName : 'Someone',
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : new Date().toISOString(),
    body: typeof row.body === 'string' ? row.body : lowFeedPushText(savedPicks),
    picks: savedPicks.length > 0 ? savedPicks : picks,
    clearedAt: null,
  })
}

export async function pullLowFeed(barnId: string): Promise<void> {
  if (!supabase) return
  const { data, error } = await supabase
    .from('low_feed_reports')
    .select('id, reporter_name, created_at, cleared_at, picks')
    .eq('barn_id', barnId)
    .is('cleared_at', null)
    .order('created_at', { ascending: false })
  if (error) return
  const outbox = await listOutbox()
  const pendingReportIds = outbox
    .filter((entry) => entry.entity === 'lowFeedReports')
    .map((entry) => {
      const payload = entry.payload as { reportId?: string } | null
      return payload?.reportId || entry.entityId
    })
  const pendingClearIds = outbox.filter((entry) => entry.entity === 'lowFeedClears').map((entry) => entry.entityId)
  const remote: LowFeedReport[] = []
  for (const row of data ?? []) {
    const picks = lowFeedPicksFrom(row.picks)
    remote.push({
      id: String(row.id),
      reporterName: String(row.reporter_name ?? 'Someone'),
      createdAt: String(row.created_at),
      body: lowFeedPushText(picks),
      picks,
      clearedAt: null,
    })
  }
  writeAll(mergeLowFeedPull({ local: readAll(), remote, pendingReportIds, pendingClearIds }))
}

export async function clearLowFeed(id: string): Promise<void> {
  dropLowFeeds([id])
  if (!supabase) return
  await supabase.rpc('clear_low_feed', { p_id: id })
}
