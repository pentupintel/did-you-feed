import { describe, expect, it } from 'vitest'
import { feedingByPasture, isWholeBarnFeeding, pastureFeedCount } from './pastureFeedings'
import type { AnimalFeeding, FeedLine, Horse, MealItem, Pasture, Task } from './types'

const now = '2026-12-13T15:00:00.000Z'
const sync = { createdAt: now, updatedAt: now, deletedAt: null, syncStatus: 'local' as const, deviceId: 'd1' }

function pasture(id: string, name: string, sort: number, deletedAt: string | null = null): Pasture {
  return { id, name, sort, ...sync, deletedAt }
}
function animal(id: string, name: string, pastureId?: string | null, extra: Partial<Horse> = {}): Horse {
  return { id, name, color: 'bay', notes: '', archived: false, pastureId, ...sync, ...extra }
}
function task(id: string, horseIds: string[], kind: Task['kind'] = 'feeding'): Task {
  return { id, title: id, kind, horseIds, time: '07:00', startDate: '2026-12-01', repeat: { type: 'daily' }, ...sync } as unknown as Task
}
function meal(id: string, horseId: string, taskId: string, name: string): MealItem {
  return { id, horseId, taskId, lineId: null, name, amount: '', unit: '', prep: '', ...sync }
}

const front = pasture('p1', 'Front Field', 0)
const back = pasture('p2', 'Back Paddock', 1)
const animals = [
  animal('a', 'Willow', 'p1'),
  animal('b', 'Copper', 'p2'),
  animal('c', 'Daisy', 'p1'),
  animal('d', 'Ranger', null),
  animal('e', 'Gone', 'p1', { deletedAt: now }),
  animal('f', 'Hidden', 'p1', { archived: true }),
  animal('g', 'Orphan', 'removed-pasture'),
]
const lines: FeedLine[] = []
const feedings: AnimalFeeding[] = []

describe('whole-barn feeding by pasture', () => {
  it('knows which feedings are whole-barn', () => {
    expect(isWholeBarnFeeding(task('am', []))).toBe(true)
    expect(isWholeBarnFeeding(task('am', ['*']))).toBe(true)
    expect(isWholeBarnFeeding(task('noon', ['a', 'b']))).toBe(false)
    expect(isWholeBarnFeeding(task('water', [], 'care'))).toBe(false)
  })

  it('groups the animals it covers by pasture with No pasture last', () => {
    const view = feedingByPasture({ task: task('am', []), animals, pastures: [back, front], lines, feedings })
    expect(view.groups.map((group) => group.label)).toEqual(['Front Field', 'Back Paddock', 'No pasture'])
    expect(view.groups[0]?.rows.map((row) => row.animal.name)).toEqual(['Daisy', 'Willow'])
    expect(view.groups[2]?.rows.map((row) => row.animal.name)).toEqual(['Orphan', 'Ranger'])
  })

  it('leaves out removed and hidden animals and empty pastures', () => {
    const view = feedingByPasture({ task: task('am', []), animals: [animal('a', 'Willow', 'p1')], pastures: [front, back], lines, feedings })
    expect(view.groups.map((group) => group.label)).toEqual(['Front Field'])
  })

  it('ignores a deleted pasture and puts its animals under No pasture', () => {
    const view = feedingByPasture({ task: task('am', []), animals, pastures: [front, pasture('p2', 'Back Paddock', 1, now)], lines, feedings })
    expect(view.groups.map((group) => group.label)).toEqual(['Front Field', 'No pasture'])
  })

  it('keeps animals that skip this feeding off the list', () => {
    const skipper = animal('s', 'Skipper', 'p1', { feedByTime: true })
    const skip = { id: 'f1', horseId: 's', taskId: 'am', grain: '{"skipped":true}', hay: '', supplements: '', medications: '', ...sync } as AnimalFeeding
    const withSkip = feedingByPasture({ task: task('am', []), animals: [skipper, animal('a', 'Willow', 'p1')], pastures: [front], lines, feedings: [skip] })
    const names = withSkip.groups.flatMap((group) => group.rows.map((row) => row.animal.name))
    const plain = feedingByPasture({ task: task('am', []), animals: [skipper, animal('a', 'Willow', 'p1')], pastures: [front], lines, feedings })
    expect(plain.groups.flatMap((group) => group.rows.map((row) => row.animal.name))).toContain('Skipper')
    expect(names).toEqual(['Willow'])
  })

  it('shows what each animal gets at this feeding', () => {
    const view = feedingByPasture({
      task: task('am', []),
      animals: [animal('a', 'Willow', 'p1'), animal('c', 'Daisy', 'p1')],
      pastures: [front],
      lines,
      feedings,
      meals: [meal('m1', 'a', 'am', 'Senior mash')],
    })
    const rows = view.groups[0]?.rows ?? []
    expect(rows.find((row) => row.animal.name === 'Willow')?.items.join(' ')).toContain('Senior mash')
    expect(rows.find((row) => row.animal.name === 'Daisy')?.items).toEqual([])
  })

  it('marks animals already checked off, and nobody when the whole barn is still open', () => {
    const input = { task: task('am', []), animals: [animal('a', 'Willow', 'p1'), animal('c', 'Daisy', 'p1')], pastures: [front], lines, feedings }
    expect(feedingByPasture({ ...input, openHorseIds: ['*'] }).groups[0]?.rows.map((row) => row.fed)).toEqual([false, false])
    expect(feedingByPasture({ ...input, openHorseIds: ['a'] }).groups[0]?.rows.map((row) => [row.animal.name, row.fed])).toEqual([['Daisy', true], ['Willow', false]])
  })

  it('counts animals for a heading', () => {
    expect(pastureFeedCount(1)).toBe('1 animal')
    expect(pastureFeedCount(4)).toBe('4 animals')
  })
})
