import { describe, expect, it } from 'vitest'
import { checkoffFeedLines, feedingPlanSections, todayFeedingGroups } from './animalFeeding'
import { formatFeedPicks } from './feedMenu'
import { feedingByPasture } from './pastureFeedings'
import type { AnimalFeeding, FeedLine, Horse, MealItem, Pasture, Task } from './types'

// Made-up barn. A horse with different AM and PM amounts and a PM-only treat.
const stamp = { createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', deletedAt: null, syncStatus: 'synced' as const, deviceId: 'd' }
const AM = 'task-am'
const PM = 'task-pm'
const NOON = 'task-noon'

function task(id: string, title: string, time: string, horseIds: string[] = []): Task {
  return { ...stamp, id, title, kind: 'feeding', horseIds, time, startDate: '2026-12-01', endDate: null, repeat: { type: 'daily' },
    pinToTodayOn: null, showOnCalendar: true, alerts: true, medDays: null, dose: null, notes: '' }
}
function horse(id: string, name: string, feedByTime: boolean, extra: Partial<Horse> = {}): Horse {
  return { ...stamp, id, name, color: 'bay', notes: '', archived: false, type: 'horse', feedByTime, ...extra }
}
function line(id: string, horseId: string, position: number, text: string): FeedLine {
  return { ...stamp, id, horseId, position, text, photos: [] }
}
function meal(id: string, horseId: string, taskId: string, lineId: string | null, name: string, amount: string, unit: string, prep = ''): MealItem {
  return { ...stamp, id, horseId, taskId, lineId, name, amount, unit, prep }
}
function feeding(id: string, horseId: string, taskId: string, lineIds: string[]): AnimalFeeding {
  return { ...stamp, id, horseId, taskId, grain: formatFeedPicks(lineIds.map((lineId) => ({ lineId, amount: '' }))), hay: '', supplements: '', medications: '' }
}

const tasks = [task(AM, 'Morning feed', '07:00'), task(NOON, 'Noon feeding', '12:00', ['h-rusty']), task(PM, 'Evening feed', '19:00')]
const pastures: Pasture[] = [{ ...stamp, id: 'p-front', name: 'Front Field', sort: 0 } as Pasture]
// Older style: one plan for every feeding, combined AM/PM text on the lines.
const rusty = horse('h-rusty', 'Rusty', false, { pastureId: 'p-front' } as Partial<Horse>)
// Newer style: fed by the clock.
const juniper = horse('h-juniper', 'Juniper', true, { pastureId: 'p-front' } as Partial<Horse>)
const lines = [
  line('l-grain', 'h-rusty', 0, 'Senior feed: 2 qt AM, 3 qt PM'),
  line('l-hay', 'h-rusty', 1, 'Timothy hay: 1 flake AM, 2 flakes PM'),
  line('l-treat', 'h-rusty', 2, 'Scratch grains: 1 cup PM treat'),
  line('j-grain', 'h-juniper', 0, '[feed] Ration balancer · 1 scoop'),
  line('j-carrot', 'h-juniper', 1, '[feed] Carrots · 2'),
]
const feedings = [
  feeding('f1', 'h-rusty', AM, ['l-grain', 'l-hay', 'l-treat']),
  feeding('f2', 'h-rusty', PM, ['l-grain', 'l-hay', 'l-treat']),
  feeding('f3', 'h-juniper', AM, ['j-grain']),
  feeding('f4', 'h-juniper', PM, ['j-grain', 'j-carrot']),
]
const meals = [
  meal('m1', 'h-rusty', AM, 'l-grain', 'Senior feed', '2', 'qt'),
  meal('m2', 'h-rusty', AM, 'l-hay', 'Timothy hay', '1', 'flake'),
  meal('m3', 'h-rusty', PM, 'l-grain', 'Senior feed', '3', 'qt', 'soaked'),
  meal('m4', 'h-rusty', PM, 'l-hay', 'Timothy hay', '2', 'flakes'),
  meal('m5', 'h-rusty', PM, 'l-treat', 'Scratch grains', '1', 'cup', 'treat'),
  meal('m6', 'h-juniper', AM, 'j-grain', 'Ration balancer', '1', 'scoop'),
  meal('m7', 'h-juniper', PM, 'j-grain', 'Ration balancer', '1.5', 'scoops'),
  meal('m8', 'h-juniper', PM, 'j-carrot', 'Carrots', '2', ''),
]
const animals = [rusty, juniper]
const view = (taskId: string, animal: Horse) => checkoffFeedLines({ animal, taskId, feedings, lines, meals })

describe('each feeding shows only its own instructions', () => {
  it('morning shows morning amounts and no evening-only treat', () => {
    expect(view(AM, rusty)).toEqual(['Senior feed · 2 qt', 'Timothy hay · 1 flake'])
    expect(view(AM, juniper)).toEqual(['Ration balancer · 1 scoop'])
    expect(view(AM, rusty).join(' ')).not.toMatch(/PM|Scratch|3 qt|2 flakes/)
  })

  it('evening shows evening amounts and the evening-only treat', () => {
    expect(view(PM, rusty)).toEqual(['Senior feed · 3 qt · soaked', 'Timothy hay · 2 flakes', 'Scratch grains · 1 cup · treat'])
    expect(view(PM, juniper)).toEqual(['Ration balancer · 1.5 scoops', 'Carrots · 2'])
    expect(view(PM, rusty).join(' ')).not.toMatch(/AM|1 flake|2 qt/)
  })

  it('the by-pasture sheet and the plain sheet say the same thing for one meal', () => {
    for (const taskId of [AM, PM]) {
      const t = tasks.find((row) => row.id === taskId)!
      const byPasture = feedingByPasture({ task: t, animals, pastures, lines, feedings, meals, openHorseIds: ['*'] })
      const plain = todayFeedingGroups({ task: t, animals, lines, feedings, meals })
      const pastureRows = byPasture.groups.flatMap((group) => group.rows.map((row) => [row.animal.name, row.items]))
      expect(pastureRows).toEqual(plain.feeding.map((row) => [row.name, row.items]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))
    }
    const morning = feedingByPasture({ task: tasks[0]!, animals, pastures, lines, feedings, meals })
    expect(morning.groups[0]!.rows.find((row) => row.animal.id === 'h-rusty')!.items).toEqual(['Senior feed · 2 qt', 'Timothy hay · 1 flake'])
  })

  it('the horse profile keeps the full plan, one section per feeding', () => {
    const sections = feedingPlanSections({ animal: rusty, tasks, lines, feedings, meals })
    expect(sections.map((row) => row.title)).toEqual(['Morning feed', 'Evening feed'])
    expect(sections[0]!.lines).toEqual(['Senior feed · 2 qt', 'Timothy hay · 1 flake'])
    expect(sections[1]!.lines).toContain('Scratch grains · 1 cup · treat')
  })

  it('a line with no meal rows anywhere still shows as before', () => {
    const plainLines = [line('x-1', 'h-x', 0, '[feed] Oats · 1 scoop')]
    const x = horse('h-x', 'Pip', true)
    const rows = [feeding('fx', 'h-x', AM, ['x-1'])]
    expect(checkoffFeedLines({ animal: x, taskId: AM, feedings: rows, lines: plainLines, meals: [] })).toEqual(['Oats · 1 scoop'])
  })

  it('an item unticked for this feeding stays off even if an old meal row is left', () => {
    const stale = [...meals, meal('m9', 'h-juniper', AM, 'j-carrot', 'Carrots', '1', '')]
    expect(checkoffFeedLines({ animal: juniper, taskId: AM, feedings, lines, meals: stale })).toEqual(['Ration balancer · 1 scoop'])
  })
})
