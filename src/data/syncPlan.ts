import { careRefusalCopy } from '../domain/careRefusal'
import { remoteCopyWins, serverStampCoversLocal } from '../domain/syncWinner'
import type { OutboxEntry } from '../domain/types'

export const SAVE_RETRY = "Couldn't save. Will retry."
const retryTold = new Set<string>()

const BARN_ENTITIES = new Set([
  'horses',
  'people',
  'tasks',
  'events',
  'completions',
  'chips',
  'feedLines',
  'animalFeedings',
  'animalGear',
  'mealItems',
  'journalNotes',
  'pastures',
  'projects',
  'projectSignups',
  'lowFeedReports',
  'lowFeedClears',
  'waterResolves',
])

/** The barn table is not there yet. Leave the outbox entry and keep syncing the rest. */
export class SyncSkip extends Error {}

export interface SyncBatch {
  /** Outbox ids that can be deleted. Includes older duplicates of a confirmed change. */
  confirmed: string[]
  failed: boolean
  /** A barn write was refused. Those entries are not retried until the next edit. */
  denied?: boolean
}

const deniedIds = new Set<string>()
const retries = new Map<string, { count: number; nextAt: number }>()

/** A refused or missing-row error. Network failures are not in this set. */
export function isClientRefusal(error: unknown): boolean {
  if (isPermissionDenied(error)) return true
  if (!error || typeof error !== 'object') return false
  const row = error as { message?: string; code?: string; status?: number }
  if (row.code === 'P0001' || row.code === 'PGRST116' || row.code === 'PGRST202') return true
  if (typeof row.status === 'number' && row.status >= 400 && row.status < 500) return true
  const message = (row.message ?? '').toLowerCase()
  return message.includes('not allowed') || message.includes('p0001')
}

export const OUTBOX_RETRY_CAP = 4

export function resetOutboxRetries(): void {
  retries.clear()
}

/** P0001 and other 4xx errors retry with backoff, then stop. Anything else stays queued. */
export function outboxRetryDecision(id: string, error: unknown, now: number): 'keep' | 'wait' | 'retry' | 'drop' {
  if (!isClientRefusal(error)) return 'keep'
  const row = retries.get(id)
  if (row && now < row.nextAt) return 'wait'
  const count = (row?.count ?? 0) + 1
  if (count >= OUTBOX_RETRY_CAP) {
    retries.delete(id)
    return 'drop'
  }
  const backoff = Math.min(1000 * 2 ** (count - 1), 30_000)
  retries.set(id, { count, nextAt: now + backoff })
  return 'retry'
}

export function isPermissionDenied(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const row = error as { message?: string; code?: string; status?: number; denied?: boolean }
  if (row.denied) return true
  if (row.status === 401 || row.status === 403) return true
  if (row.code === '42501' || row.code === 'PGRST301') return true
  const message = (row.message ?? '').toLowerCase()
  return message.includes('row-level security') || message.includes('permission denied') || message.includes('42501')
}

/** Latest change per record, in the order the first change was made. Settings are not barn rows. */
export function barnChanges(entries: OutboxEntry[]): { send: OutboxEntry; drop: string[] }[] {
  const groups = new Map<string, OutboxEntry[]>()
  const order: string[] = []
  const sorted = [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  for (const entry of sorted) {
    if (!BARN_ENTITIES.has(entry.entity)) continue
    const key = `${entry.entity}:${entry.entityId}`
    const group = groups.get(key)
    if (group) group.push(entry)
    else {
      groups.set(key, [entry])
      order.push(key)
    }
  }
  return order.map((key) => {
    const group = groups.get(key) ?? []
    const send = group[group.length - 1]
    return { send, drop: group.map((entry) => entry.id) }
  })
}

export async function confirmChanges(
  entries: OutboxEntry[],
  push: (entry: OutboxEntry) => Promise<void>,
  now = Date.now(),
): Promise<SyncBatch> {
  const confirmed: string[] = []
  let denied = false
  let failed = false
  for (const change of barnChanges(entries)) {
    if (deniedIds.has(change.send.id)) continue
    const waiting = retries.get(change.send.id)
    if (waiting && now < waiting.nextAt) {
      failed = true
      continue
    }
    try {
      await push(change.send)
      retries.delete(change.send.id)
      confirmed.push(...change.drop)
    } catch (error) {
      if (error instanceof SyncSkip) continue
      console.error('Could not save a barn change', error)
      const refusal = careRefusalCopy(error)
      if (refusal) {
        denied = true
        for (const id of change.drop) deniedIds.add(id)
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('dyf-toast', { detail: { message: refusal, ms: 5000 } }))
        }
        continue
      }
      if (isPermissionDenied(error)) {
        denied = true
        for (const id of change.drop) deniedIds.add(id)
        continue
      }
      const decision = outboxRetryDecision(change.send.id, error, now)
      if (decision === 'drop') {
        console.error('Stopped retrying a barn change', change.send.entity, change.send.entityId, error)
        confirmed.push(...change.drop)
        continue
      }
      failed = true
      if (decision === 'retry' && !retryTold.has(change.send.id)) {
        retryTold.add(change.send.id)
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('dyf-toast', { detail: { message: SAVE_RETRY, ms: 4000 } }))
        }
      }
    }
  }
  const leftovers = entries.filter((entry) => !BARN_ENTITIES.has(entry.entity)).map((entry) => entry.id)
  confirmed.push(...leftovers)
  return { confirmed, failed, denied }
}

export function rowsToImport<T extends { id: string }>(localIds: Iterable<string>, remote: T[]): T[] {
  const have = new Set(localIds)
  return remote.filter((row) => row.id && !have.has(row.id))
}

/**
 * Whether a pulled meal or gear row may replace the phone copy.
 * A newer local edit stays. A row still waiting to upload stays.
 * Applying a row stores deleted_at. It does not remove the record.
 */
export function carePullDecision(input: {
  localUpdatedAt: string | null
  remoteUpdatedAt: string
  pending: boolean
  adoptTies?: boolean
}): 'keep' | 'apply' {
  if (!input.localUpdatedAt) return input.pending ? 'keep' : 'apply'
  const remoteIsNewer = input.adoptTies
    ? serverStampCoversLocal(input.localUpdatedAt, input.remoteUpdatedAt)
    : remoteCopyWins(input.localUpdatedAt, input.remoteUpdatedAt)
  if (input.pending && !remoteIsNewer) return 'keep'
  if (!remoteIsNewer) return 'keep'
  return 'apply'
}

/** A phone with no barn records must not upload that emptiness over the server. */
export function shouldUploadWholeBarn(counts: {
  horses: number
  people: number
  tasks: number
  events: number
  completions: number
}): boolean {
  return counts.horses + counts.people + counts.tasks + counts.events + counts.completions > 0
}
