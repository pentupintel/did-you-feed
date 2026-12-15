export interface CountRow {
  barnId: string
  table: string
  deleted?: boolean
}

export interface BarnCounts {
  barnId: string
  animals: number
  tasks: number
  completions: number
  feedLines: number
  animalFeedings: number
}

const TABLES = ['animals', 'tasks', 'completions', 'feedLines', 'animalFeedings'] as const

/** Live rows only. A soft-deleted row is not in the count. */
export function countsByBarn(rows: CountRow[]): BarnCounts[] {
  const byBarn = new Map<string, BarnCounts>()
  for (const row of rows) {
    if (row.deleted) continue
    const current = byBarn.get(row.barnId) ?? {
      barnId: row.barnId,
      animals: 0,
      tasks: 0,
      completions: 0,
      feedLines: 0,
      animalFeedings: 0,
    }
    if (row.table === 'animals') current.animals += 1
    else if (row.table === 'tasks') current.tasks += 1
    else if (row.table === 'completions') current.completions += 1
    else if (row.table === 'feedLines') current.feedLines += 1
    else if (row.table === 'animalFeedings') current.animalFeedings += 1
    byBarn.set(row.barnId, current)
  }
  return [...byBarn.values()].sort((a, b) => a.barnId.localeCompare(b.barnId))
}

export interface FingerprintRow {
  id: string
  updatedAt: string
  textLength: number
}

/** A stable check of ids, timestamps, and text lengths. No names, emails, or photos. */
export function contentFingerprint(rows: FingerprintRow[]): string {
  const parts = [...rows]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((row) => `${row.id}|${row.updatedAt}|${row.textLength}`)
  let hash = 2166136261
  const text = parts.join('\n')
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function countsMatch(left: BarnCounts[], right: BarnCounts[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

export { TABLES }
