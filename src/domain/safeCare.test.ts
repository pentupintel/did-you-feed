import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { feedingChoresForAnimal } from './animalFeeding'
import { countsByBarn, contentFingerprint, countsMatch } from './barnReconcile'
import { doseWasLogged } from './dose'
import { animalOnRoster } from './schedule'
import { ANIMAL_CHOICES, type Horse, type Task } from './types'
import { isWaterTroughTask } from './water'
import { hashOnAppOpen } from './gate'

function animal(partial: Partial<Horse> = {}): Horse {
  return {
    id: 'charlie',
    name: 'Charlie',
    color: 'chestnut',
    notes: '',
    archived: false,
    createdAt: '2026-12-01T15:00:00.000Z',
    updatedAt: '2026-12-01T15:00:00.000Z',
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

function task(partial: Partial<Task> = {}): Task {
  return {
    id: 'feed',
    title: 'Evening feed',
    kind: 'feeding',
    horseIds: [],
    time: '17:00',
    startDate: '2026-12-01',
    repeat: { type: 'daily' },
    pinToTodayOn: null,
    showOnCalendar: true,
    alerts: true,
    medDays: null,
    dose: null,
    notes: '',
    createdAt: '2026-12-01T15:00:00.000Z',
    updatedAt: '2026-12-01T15:00:00.000Z',
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

function outsideRoutines(sql: string): string {
  let outside = true
  let text = ''
  for (let i = 0; i < sql.length; i += 1) {
    if (sql.startsWith('$$', i)) {
      outside = !outside
      i += 1
      continue
    }
    if (outside) text += sql[i]
  }
  return text
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
}

describe('safe care', () => {
  it('shows a meal only from picks or fields tagged to that meal', () => {
    expect(doseWasLogged('med', '', 'given')).toBe(false)
    expect(doseWasLogged('med', '2 tabs', 'given')).toBe(true)
    expect(doseWasLogged('med', '2 tabs', 'skipped')).toBe(false)
    expect(doseWasLogged('med', '2 tabs', 'not_given')).toBe(false)
    expect(doseWasLogged('feeding', '2 tabs', 'given')).toBe(false)
  })

  it('leaves an animal off a day that is before it was added', () => {
    const later = animal({ createdAt: '2026-12-10T16:00:00.000Z' })
    expect(animalOnRoster(later, '2026-12-09')).toBe(false)
    expect(animalOnRoster(later, '2026-12-10')).toBe(true)
    expect(animalOnRoster(animal({ createdAt: '' }), '2026-01-01')).toBe(true)
  })

  it('does not copy a cow chore onto a horse', () => {
    const chores = [
      task({ id: 'all', horseIds: [] }),
      task({ id: 'cow', horseIds: ['bessie'] }),
      task({ id: 'charlie', horseIds: ['charlie'] }),
    ]
    expect(feedingChoresForAnimal(chores, 'charlie').map((row) => row.id)).toEqual(['all', 'charlie'])
  })

  it('still treats a renamed trough as a trough when the chore type says so', () => {
    expect(isWaterTroughTask({ title: 'Hose by the gate', choreType: 'water_trough' })).toBe(true)
    expect(isWaterTroughTask({ title: 'Water bucket', choreType: null })).toBe(false)
    expect(isWaterTroughTask({ title: 'Water troughs' })).toBe(true)
  })

  it('offers cows and donkeys in the picker', () => {
    const types = ANIMAL_CHOICES.map((choice) => choice.type)
    expect(types).toContain('cow')
    expect(types).toContain('donkey')
  })

  it('counts live rows per barn and ignores a soft-deleted one', () => {
    const rows = [
      { barnId: 'a', table: 'animals' },
      { barnId: 'a', table: 'animals', deleted: true },
      { barnId: 'b', table: 'tasks' },
    ]
    const counts = countsByBarn(rows)
    expect(counts).toEqual([
      { barnId: 'a', animals: 1, tasks: 0, completions: 0, feedLines: 0, animalFeedings: 0 },
      { barnId: 'b', animals: 0, tasks: 1, completions: 0, feedLines: 0, animalFeedings: 0 },
    ])
    const stamp = contentFingerprint([
      { id: '2', updatedAt: '2026-12-01T00:00:00.000Z', textLength: 4 },
      { id: '1', updatedAt: '2026-12-01T00:00:00.000Z', textLength: 3 },
    ])
    expect(stamp).toBe(contentFingerprint([
      { id: '1', updatedAt: '2026-12-01T00:00:00.000Z', textLength: 3 },
      { id: '2', updatedAt: '2026-12-01T00:00:00.000Z', textLength: 4 },
    ]))
    expect(countsMatch(counts, countsByBarn(rows))).toBe(true)
  })

  it('adds nullable columns and does not rewrite existing rows', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261210140000_safe_care.sql', import.meta.url), 'utf8')
    const body = outsideRoutines(sql)
    expect(body.toLowerCase()).not.toMatch(/\bupdate\b/)
    expect(body.toLowerCase()).not.toMatch(/\bdelete\b/)
    expect(body.toLowerCase()).not.toMatch(/\bdrop\b/)
    expect(body.toLowerCase()).not.toMatch(/alter\s+type/)
    const adds = body.split('\n').filter((line) => /add column/i.test(line))
    expect(adds.length).toBeGreaterThan(0)
    for (const line of adds) expect(line.toLowerCase()).not.toContain('default')
    expect(sql).toContain('chore_type')
    expect(sql).toContain('reject_member_care_write')
    expect(sql).toContain('Do not re-run')
  })

  it('lands on Today, keeps notices after sign-out, and keeps the add button in the heading', () => {
    expect(hashOnAppOpen('#/calendar', true)).toBe('#/today')
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    const signOut = remote.slice(remote.indexOf('export async function signOut'), remote.indexOf('let linking'))
    expect(signOut).not.toContain('push_subscriptions')
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    const add = css.slice(css.indexOf('.today-add {'), css.indexOf('.today-add.is-floating'))
    expect(add).toContain('flex: none')
    expect(add).not.toContain('position: fixed')
    expect(css).toContain('bottom: calc(76px + env(safe-area-inset-bottom, 0px))')
    const today = readFileSync(new URL('../screens/Today.tsx', import.meta.url), 'utf8')
    const due = today.indexOf('<DueToday')
    const missed = today.indexOf('aria-expanded={missedOpen}')
    const banner = today.indexOf('<InstallBanner')
    expect(due).toBeGreaterThan(0)
    expect(banner).toBeGreaterThan(due)
    expect(missed).toBeGreaterThan(banner)
  })
})
