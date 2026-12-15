import { parseFeedLineText } from './feedMenu'

export const LOW_FEED_GAP_MS = 30 * 60 * 1000
export const MAX_LOW_FEED_PICKS = 60

/** One bag (or the unlisted fallback) a person marked as running low. */
export interface LowFeedPick {
  horseId: string
  horseName: string
  lineId: string | null
  label: string
}

export interface LowFeedRequest {
  horseId: string
  lineId: string | null
  label: string
}

export function firstName(name: string): string {
  const word = name.trim().split(/\s+/).find(Boolean)
  return word || 'Someone'
}

/** "1 scoop of 12%" becomes "12%". A line with no quantity is kept as written. */
export function shortFeedLabel(text: string): string {
  const named = parseFeedLineText(text).name || text
  const clean = named.trim().replace(/\s+/g, ' ')
  if (!clean) return ''
  const stripped = clean
    .replace(
      /^(?:\d+(?:[./]\d+)?|a|an|one|two|three|four|five|half)\s+(?:scoops?|flakes?|cups?|pounds?|lbs?|bags?|handfuls?|quarts?|qts?|cans?)\s+of\s+/i,
      '',
    )
    .trim()
  return stripped || clean
}

export function readLowFeedRequests(value: unknown): LowFeedRequest[] {
  if (!Array.isArray(value)) return []
  const out: LowFeedRequest[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const row = item as { horseId?: unknown; lineId?: unknown; label?: unknown }
    if (typeof row.horseId !== 'string' || !row.horseId) continue
    out.push({
      horseId: row.horseId,
      lineId: typeof row.lineId === 'string' && row.lineId ? row.lineId : null,
      label: typeof row.label === 'string' ? row.label.trim() : '',
    })
    if (out.length >= MAX_LOW_FEED_PICKS) break
  }
  return out
}

/** Keep a pick only when the horse is in this barn. A real line uses its saved text. */
export function resolveLowFeedPicks(
  requested: LowFeedRequest[],
  horses: { id: string; name: string; deletedAt?: string | null }[],
  lines: { id: string; horseId: string; text: string; deletedAt?: string | null }[],
  trustLabels: boolean,
): LowFeedPick[] {
  const out: LowFeedPick[] = []
  for (const request of requested) {
    const horse = horses.find((item) => item.id === request.horseId && !item.deletedAt)
    if (!horse) continue
    const horseName = horse.name.trim() || 'Horse'
    if (!request.lineId) {
      const pick = { horseId: horse.id, horseName, lineId: null, label: 'Feed (not listed)' }
      if (!out.some((item) => sameLowFeedPick(item, pick))) out.push(pick)
      continue
    }
    const line = lines.find((item) => item.id === request.lineId && item.horseId === horse.id && !item.deletedAt)
    const label = line ? shortFeedLabel(line.text) : trustLabels ? request.label : ''
    if (!label) continue
    const pick = { horseId: horse.id, horseName, lineId: line ? line.id : request.lineId, label }
    if (!out.some((item) => sameLowFeedPick(item, pick))) out.push(pick)
  }
  return out
}

export function sameLowFeedPick(a: LowFeedPick, b: LowFeedPick): boolean {
  return a.horseId === b.horseId && (a.lineId ?? null) === (b.lineId ?? null)
}

/** Today's newest feeding check-off, if there is one. A low-feed notice can use it. */
export function latestFeedingCompletionId(
  completions: { id: string; kindSnapshot?: string | null; date: string; createdAt: string; deletedAt?: string | null }[],
  today: string,
): string | null {
  const rows = completions
    .filter((item) => !item.deletedAt && item.kindSnapshot === 'feeding' && item.date === today)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return rows[0]?.id ?? null
}

function joinLabels(labels: string[]): string {
  if (labels.length <= 1) return labels[0] ?? ''
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
}

/** Banner and the queued report share one id. A second id makes Got feed clear a row that was never inserted. */
export function lowFeedReportIds(reportId: string): { bannerId: string; queuedReportId: string } {
  return { bannerId: reportId, queuedReportId: reportId }
}

/**
 * Open server rows, plus a local banner that has not synced yet.
 * A local id the server does not have is dropped once its report has left the outbox.
 * A clear that is still queued stays off the list.
 */
export function mergeLowFeedPull<T extends { id: string }>(input: {
  local: T[]
  remote: T[]
  pendingReportIds: string[]
  pendingClearIds: string[]
}): T[] {
  const clears = new Set(input.pendingClearIds)
  const pending = new Set(input.pendingReportIds)
  const remote = input.remote.filter((row) => !clears.has(row.id))
  const remoteIds = new Set(remote.map((row) => row.id))
  const kept = input.local.filter((row) => !remoteIds.has(row.id) && pending.has(row.id) && !clears.has(row.id))
  return [...remote, ...kept]
}

/** "Sent. Everyone was told Charlie is low on Grain." */
export function lowFeedSentMessage(picks: LowFeedPick[]): string {
  const groups: { name: string; labels: string[] }[] = []
  for (const pick of picks) {
    const label = pick.label.trim()
    if (!label) continue
    const name = pick.horseName.trim() || 'Horse'
    let group = groups.find((item) => item.name === name)
    if (!group) {
      group = { name, labels: [] }
      groups.push(group)
    }
    if (!group.labels.includes(label)) group.labels.push(label)
  }
  if (groups.length === 0) return 'Sent. Everyone was told feed is low.'
  const parts = groups.map((group) => `${group.name} is low on ${joinLabels(group.labels)}`)
  return `Sent. Everyone was told ${parts.join(' and ')}.`
}

/** "Charlie: 12%, Senior · Maple: Senior" */
export function lowFeedPushText(picks: LowFeedPick[]): string {
  const groups: { horseId: string; name: string; labels: string[] }[] = []
  for (const pick of picks) {
    const label = pick.label.trim()
    if (!label) continue
    let group = groups.find((item) => item.horseId === pick.horseId)
    if (!group) {
      group = { horseId: pick.horseId, name: pick.horseName.trim() || 'Horse', labels: [] }
      groups.push(group)
    }
    if (!group.labels.includes(label)) group.labels.push(label)
  }
  return groups.map((group) => `${group.name}: ${group.labels.join(', ')}`).join(' · ')
}

/** New lines join the open alert. A second push waits until the half hour has passed. */
export function mergeLowFeedPicks(existing: LowFeedPick[], incoming: LowFeedPick[]): LowFeedPick[] {
  const out = [...existing]
  for (const pick of incoming) {
    if (!out.some((item) => sameLowFeedPick(item, pick))) out.push(pick)
  }
  return out
}

export function lowFeedAllowed(lastPushedAt: string | null, now: Date): boolean {
  if (!lastPushedAt) return true
  const then = new Date(lastPushedAt).getTime()
  if (!Number.isFinite(then)) return true
  return now.getTime() - then >= LOW_FEED_GAP_MS
}

export function lowFeedPicksFrom(value: unknown): LowFeedPick[] {
  if (!Array.isArray(value)) return []
  const out: LowFeedPick[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const row = item as { horseId?: unknown; horseName?: unknown; lineId?: unknown; label?: unknown }
    if (typeof row.horseId !== 'string' || typeof row.label !== 'string') continue
    out.push({
      horseId: row.horseId,
      horseName: typeof row.horseName === 'string' ? row.horseName : 'Horse',
      lineId: typeof row.lineId === 'string' && row.lineId ? row.lineId : null,
      label: row.label,
    })
  }
  return out
}
