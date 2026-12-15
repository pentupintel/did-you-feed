import { describe, expect, it } from 'vitest'
import { featuresFromRows, NO_FEATURES } from './barnFeatures'
import {
  filterChoices,
  filterChoreGroups,
  filterGroups,
  groupAnimals,
  groupChores,
  planPastureAdd,
  planPastureRemove,
  planPastureRename,
} from './pastures'
import type { OpenItem } from './schedule'
import type { Horse, Pasture } from './types'

const now = '2026-12-13T15:00:00.000Z'
const base = { now, deviceId: 'd1' }

function pasture(id: string, name: string, sort: number, deletedAt: string | null = null): Pasture {
  return { id, name, sort, createdAt: now, updatedAt: now, deletedAt, syncStatus: 'local', deviceId: 'd1' }
}

function animal(id: string, name: string, pastureId?: string | null): Horse {
  return {
    id, name, color: 'bay', notes: '', archived: false, pastureId,
    createdAt: now, updatedAt: now, deletedAt: null, syncStatus: 'local', deviceId: 'd1',
  }
}

function item(taskId: string, openHorseIds: string[]): OpenItem {
  return {
    task: { id: taskId, title: taskId, horseIds: openHorseIds.filter((id) => id !== '*') } as OpenItem['task'],
    date: '2026-12-13',
    at: new Date(now),
    openHorseIds,
    when: 'now' as OpenItem['when'],
    med: null,
  }
}

const front = pasture('p1', 'Front field', 0)
const back = pasture('p2', 'Back paddock', 1)

describe('barn switches', () => {
  it('stay off unless a row says enabled true', () => {
    expect(featuresFromRows(null)).toEqual(NO_FEATURES)
    expect(featuresFromRows([{ feature: 'pastures', enabled: 'true' }])).toEqual(NO_FEATURES)
    expect(featuresFromRows([{ feature: 'pastures', enabled: true }, { feature: 'projects', enabled: false }])).toEqual({ pastures: true, projects: false })
    expect(featuresFromRows([{ feature: 'unknown', enabled: true }])).toEqual(NO_FEATURES)
  })
})

describe('grouping animals', () => {
  const animals = [animal('a', 'Biscuit', 'p1'), animal('b', 'Maple', 'p2'), animal('c', 'Pip'), animal('d', 'Clover', 'gone')]
  it('puts animals under their pasture and the rest under No pasture, last', () => {
    const groups = groupAnimals(animals, [front, back, pasture('gone', 'Old', 2, now)])
    expect(groups.map((g) => g.label)).toEqual(['Front field', 'Back paddock', 'No pasture'])
    expect(groups[2]?.rows.map((r) => r.name)).toEqual(['Pip', 'Clover'])
  })
  it('leaves out empty pastures and filters to one', () => {
    const groups = groupAnimals([animal('a', 'Biscuit', 'p1')], [front, back])
    expect(groups.map((g) => g.key)).toEqual(['p1'])
    expect(filterGroups(groupAnimals(animals, [front, back]), 'p2').map((g) => g.key)).toEqual(['p2'])
    expect(filterGroups(groupAnimals(animals, [front, back]), 'none').map((g) => g.key)).toEqual(['none'])
  })
  it('shows a No pasture chip only when someone has none', () => {
    expect(filterChoices([front], [animal('a', 'A', 'p1')]).map((c) => c.key)).toEqual(['all', 'p1'])
    expect(filterChoices([front], [animal('a', 'A', 'p1'), animal('b', 'B')]).map((c) => c.key)).toEqual(['all', 'p1', 'none'])
  })
})

describe('grouping chores', () => {
  const animals = [animal('a', 'Biscuit', 'p1'), animal('b', 'Maple', 'p2'), animal('c', 'Pip')]
  it('whole-barn first, a mixed chore under both pastures', () => {
    const groups = groupChores([item('hay', ['a', 'b']), item('water', []), item('feed', ['c'])], animals, [front, back])
    expect(groups.map((g) => g.key)).toEqual(['barn', 'p1', 'p2', 'none'])
    expect(groups[1]?.rows.map((r) => r.task.id)).toEqual(['hay'])
    expect(groups[2]?.rows.map((r) => r.task.id)).toEqual(['hay'])
  })
  it('a chore with no named animals is whole-barn even when its open list names everyone', () => {
    const everyone = { ...item('feed-all', ['a', 'b', 'c']), task: { id: 'feed-all', title: 'x', horseIds: [] } as unknown as OpenItem['task'] }
    expect(groupChores([everyone], animals, [front, back]).map((g) => g.key)).toEqual(['barn'])
  })
  it('a filter keeps whole-barn chores', () => {
    const groups = groupChores([item('hay', ['a']), item('water', ['*']), item('feed', ['b'])], animals, [front, back])
    expect(filterChoreGroups(groups, 'p2').map((g) => g.key)).toEqual(['barn', 'p2'])
  })
})

describe('pasture edits', () => {
  it('only an owner or co-owner changes pastures', () => {
    expect('error' in planPastureAdd({ ...base, name: 'Lower field', pastures: [], id: 'x', role: 'helper' })).toBe(true)
    expect('row' in planPastureAdd({ ...base, name: 'Lower field', pastures: [], id: 'x', role: 'helper', coOwner: true })).toBe(true)
    expect('row' in planPastureAdd({ ...base, name: 'Lower field', pastures: [], id: 'x', role: 'owner' })).toBe(true)
  })
  it('refuses empty and duplicate names, and sorts new ones last', () => {
    expect('error' in planPastureAdd({ ...base, name: '  ', pastures: [], id: 'x', role: 'owner' })).toBe(true)
    expect('error' in planPastureAdd({ ...base, name: 'front FIELD', pastures: [front], id: 'x', role: 'owner' })).toBe(true)
    const added = planPastureAdd({ ...base, name: 'Lower field', pastures: [front, back], id: 'x', role: 'owner' })
    expect('row' in added && added.row.sort).toBe(2)
  })
  it('renames, and removing is a soft delete', () => {
    const renamed = planPastureRename({ ...base, existing: front, name: 'North field', pastures: [front, back], role: 'owner' })
    expect('row' in renamed && renamed.row.name).toBe('North field')
    expect('error' in planPastureRename({ ...base, existing: front, name: 'Back paddock', pastures: [front, back], role: 'owner' })).toBe(true)
    const removed = planPastureRemove({ ...base, existing: front, role: 'owner' })
    expect('row' in removed && removed.row.deletedAt).toBe(now)
  })
})
