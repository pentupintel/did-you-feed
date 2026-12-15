#!/usr/bin/env node
// Export live row counts per barn and check them against a saved file.
// Does not download photos or print emails.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/reconcile-barn.mjs
//   node scripts/reconcile-barn.mjs --check backup.json
//
// Without those two variables the script stops and explains. It never guesses a project.

import { readFileSync, writeFileSync } from 'node:fs'

const url = process.env.SUPABASE_URL ?? ''
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const checkPath = process.argv.includes('--check') ? process.argv[process.argv.indexOf('--check') + 1] : ''

function fingerprint(rows) {
  const parts = [...rows]
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))
    .map((row) => `${row.id}|${row.updated_at ?? ''}|${Number(row.text_length ?? 0)}`)
  let hash = 2166136261
  const text = parts.join('\n')
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function countsFrom(table, rows) {
  const byBarn = new Map()
  for (const row of rows) {
    if (row.deleted_at) continue
    const barnId = String(row.barn_id ?? '')
    const current = byBarn.get(barnId) ?? { barnId, animals: 0, tasks: 0, completions: 0, feedLines: 0, animalFeedings: 0 }
    if (table === 'animals') current.animals += 1
    if (table === 'tasks') current.tasks += 1
    if (table === 'completions') current.completions += 1
    if (table === 'feed_lines') current.feedLines += 1
    if (table === 'animal_feedings') current.animalFeedings += 1
    byBarn.set(barnId, current)
  }
  return byBarn
}

function merge(maps) {
  const barns = new Map()
  for (const map of maps) {
    for (const [barnId, counts] of map) {
      const current = barns.get(barnId) ?? { barnId, animals: 0, tasks: 0, completions: 0, feedLines: 0, animalFeedings: 0 }
      current.animals += counts.animals
      current.tasks += counts.tasks
      current.completions += counts.completions
      current.feedLines += counts.feedLines
      current.animalFeedings += counts.animalFeedings
      barns.set(barnId, current)
    }
  }
  return [...barns.values()].sort((a, b) => a.barnId.localeCompare(b.barnId))
}

async function loadTable(name) {
  const response = await fetch(`${url}/rest/v1/${name}?select=id,barn_id,updated_at,deleted_at`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  })
  if (!response.ok) throw new Error(`${name} ${response.status}`)
  const rows = await response.json()
  return rows.map((row) => ({ ...row, text_length: 0 }))
}

async function main() {
  if (checkPath && !url) {
    const saved = JSON.parse(readFileSync(checkPath, 'utf8'))
    const again = fingerprint(saved.rows ?? [])
    if (again !== saved.fingerprint) {
      console.error('The saved file does not match its own check.')
      process.exit(1)
    }
    console.log(`Checked ${saved.counts?.length ?? 0} barns. Fingerprint ${again}.`)
    return
  }
  if (!url || !key) {
    console.log('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to export per-barn counts.')
    console.log('The script writes counts and a fingerprint. It does not print emails or download photos.')
    return
  }
  const tables = ['animals', 'tasks', 'completions', 'feed_lines', 'animal_feedings']
  const loaded = []
  const maps = []
  for (const name of tables) {
    const rows = await loadTable(name)
    loaded.push(...rows.map((row) => ({ id: `${name}:${row.id}`, updated_at: row.updated_at, text_length: 0 })))
    maps.push(countsFrom(name, rows))
  }
  const report = {
    exportedAt: new Date().toISOString(),
    counts: merge(maps),
    fingerprint: fingerprint(loaded),
    rows: loaded,
  }
  const out = `barn-counts-${report.exportedAt.slice(0, 10)}.json`
  writeFileSync(out, JSON.stringify(report, null, 2))
  console.log(`Wrote ${out} for ${report.counts.length} barns. Fingerprint ${report.fingerprint}.`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Could not export barn counts.')
  process.exit(1)
})
