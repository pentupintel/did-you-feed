import { describe, expect, it } from 'vitest'
import { checkoffFeedLines, feedingPlanSections, todayFeedingGroups } from './animalFeeding'
import { formatFeedPicks, mealSlotLabel } from './feedMenu'
import { cleanMealFields, feedNameOnly, mealNeedsReview, splitFeedInstruction } from './feedInstruction'
import { formatDose, planDose, startDose } from './medDose'
import { chorePastureSpan, groupChoresForView, oneCheckoffCovers, pastureNamesPhrase } from './pastures'
import type { OpenItem } from './schedule'
import type { AnimalFeeding, FeedLine, Horse, MealItem, Pasture, Task } from './types'

// Made-up barn only.
const stamp = { createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', deletedAt: null, syncStatus: 'synced' as const, deviceId: 'd' }
function task(id: string, title: string, time: string, horseIds: string[] = [], kind: Task['kind'] = 'feeding'): Task {
  return { ...stamp, id, title, kind, horseIds, time, startDate: '2026-12-01', endDate: null, repeat: { type: 'daily' },
    pinToTodayOn: null, showOnCalendar: true, alerts: true, medDays: null, dose: null, notes: '' }
}
function horse(id: string, name: string, extra: Partial<Horse> = {}): Horse {
  return { ...stamp, id, name, color: 'bay', notes: '', archived: false, type: 'horse', feedByTime: true, ...extra }
}
function pasture(id: string, name: string, sort: number): Pasture {
  return { ...stamp, id, name, sort } as Pasture
}
function openItem(t: Task, open: string[]): OpenItem {
  return { task: t, date: '2026-12-14', at: new Date('2026-12-14T17:00:00Z'), openHorseIds: open, when: 'now' as OpenItem['when'], med: null }
}

describe('noon feeding across pastures shows once', () => {
  const pastures = [pasture('p1', 'Front Field', 0), pasture('p2', 'Back Paddock', 1), pasture('p3', 'Run-in Lot', 2)]
  const animals = [
    horse('a', 'Tansy', { pastureId: 'p1' } as Partial<Horse>),
    horse('b', 'Pepper', { pastureId: 'p2' } as Partial<Horse>),
    horse('c', 'Moss', { pastureId: 'p2' } as Partial<Horse>),
    horse('d', 'Ollie', { pastureId: 'p3' } as Partial<Horse>),
  ]
  const noon = task('noon', 'Noon feeding', '12:00', ['a', 'b', 'c', 'd'])
  const am = task('am', 'Morning feed', '07:00')
  const backOnly = task('hay', 'Hay net', '15:00', ['b'])

  it('All: one card under Several pastures, not one per pasture', () => {
    const groups = groupChoresForView([openItem(am, ['*']), openItem(noon, ['a', 'b', 'c', 'd']), openItem(backOnly, ['b'])], animals, pastures, 'all')
    expect(groups.map((g) => [g.label, g.rows.map((r) => r.task.title)])).toEqual([
      ['Whole barn', ['Morning feed']],
      ['Several pastures', ['Noon feeding']],
      ['Back Paddock', ['Hay net']],
    ])
    const count = groups.flatMap((g) => g.rows).filter((r) => r.task.id === 'noon').length
    expect(count).toBe(1)
  })

  it('the card names every pasture and says what one check-off covers', () => {
    const span = chorePastureSpan(openItem(noon, ['a', 'b', 'c', 'd']), animals, pastures)
    expect(pastureNamesPhrase(span)).toBe('Front Field: Tansy · Back Paddock: Pepper, Moss · Run-in Lot: Ollie')
    expect(oneCheckoffCovers(span)).toBe('One check-off covers all 4 animals.')
  })

  it('after a partial check-off only the open animals count', () => {
    const span = chorePastureSpan(openItem(noon, ['b', 'c']), animals, pastures)
    expect(span.map((r) => r.label)).toEqual(['Back Paddock'])
    const groups = groupChoresForView([openItem(noon, ['b', 'c'])], animals, pastures, 'all')
    expect(groups.map((g) => g.label)).toEqual(['Back Paddock'])
  })

  it('one pasture picked: the chore shows under that pasture', () => {
    const groups = groupChoresForView([openItem(noon, ['a', 'b', 'c', 'd'])], animals, pastures, 'p3')
    expect(groups.map((g) => g.label)).toEqual(['Run-in Lot'])
  })
})

describe('fed by the clock: a picked feed still shows at a feeding with no meal row of its own', () => {
  it('morning keeps the picked balancer even though only noon has a meal row', () => {
    const ollie = horse('o', 'Ollie')
    const lines: FeedLine[] = [{ ...stamp, id: 'o-bal', horseId: 'o', position: 0, text: '[feed] Ration balancer · 1 scoop', photos: [] }]
    const feedings: AnimalFeeding[] = [{ ...stamp, id: 'f', horseId: 'o', taskId: 'am', grain: formatFeedPicks([{ lineId: 'o-bal', amount: '' }]), hay: '', supplements: '', medications: '' }]
    const meals: MealItem[] = [{ ...stamp, id: 'n4', horseId: 'o', taskId: 'noon', lineId: 'o-bal', name: 'Ration balancer', amount: '1', unit: 'scoop', prep: '' }]
    expect(checkoffFeedLines({ animal: ollie, taskId: 'am', feedings, lines, meals })).toEqual(['Ration balancer · 1 scoop'])
  })
})

describe('older combined feed text', () => {
  it('splits only certain instructions', () => {
    expect(splitFeedInstruction('[feed] Senior · 1 scoop')).toEqual({ status: 'clear', name: 'Senior', amount: '1', unit: 'scoop', prep: '' })
    expect(splitFeedInstruction('Beet pulp: 2 cups, soaked')).toEqual({ status: 'clear', name: 'Beet pulp', amount: '2', unit: 'cups', prep: 'soaked' })
    expect(splitFeedInstruction('1.5 qt of Senior')).toEqual({ status: 'clear', name: 'Senior', amount: '1.5', unit: 'qt', prep: '' })
    expect(splitFeedInstruction('Senior feed: 2 qt AM, 2 qt PM').status).toBe('ambiguous')
    expect(splitFeedInstruction('Grain, soaked mash: 1.5 qt AM, 1.5 qt PM').status).toBe('ambiguous')
    expect(splitFeedInstruction('Hay · 2 big flakes').status).toBe('ambiguous')
    expect(splitFeedInstruction('Salt block')).toEqual({ status: 'plain', name: 'Salt block' })
  })

  it('a clear old row shows clean and opens with its amount filled in', () => {
    const row = { name: '[feed] Senior · 1 scoop', amount: '', unit: '', prep: '' }
    expect(cleanMealFields(row)).toEqual({ name: 'Senior', amount: '1', unit: 'scoop', prep: '' })
    expect(mealSlotLabel(row)).toBe('Senior · 1 scoop')
    expect(mealNeedsReview(row)).toBe(false)
  })

  it('an unclear old row shows exactly as written, flagged', () => {
    const row = { name: 'Senior feed: 2 qt AM, 2 qt PM', amount: '', unit: '', prep: '' }
    expect(mealNeedsReview(row)).toBe(true)
    expect(mealSlotLabel(row)).toBe('Senior feed: 2 qt AM, 2 qt PM · owner: check amount for this feeding')
  })

  it('a typed amount saves with the feed name alone', () => {
    expect(feedNameOnly('[feed] Senior · 1 scoop')).toBe('Senior')
    expect(feedNameOnly('Timothy hay: 1 flake AM, 2 flakes PM')).toBe('Timothy hay')
    expect(feedNameOnly('Salt block')).toBe('Salt block')
  })

  it('rows with no amount on purpose are left alone', () => {
    expect(mealSlotLabel({ name: 'Grit', amount: '', unit: '', prep: 'free choice' })).toBe('Grit · free choice')
    expect(mealNeedsReview({ name: 'Heartworm pill', amount: '', unit: '', prep: '1st of the month only' })).toBe(false)
  })
})

describe('medication dose as amount + unit', () => {
  it('needs both for a new dose', () => {
    expect(planDose({ amount: '', unit: '', other: '', legacy: null })).toEqual({ error: 'Add the amount.' })
    expect(planDose({ amount: '2', unit: '', other: '', legacy: null })).toEqual({ error: 'Pick a unit.' })
    expect(planDose({ amount: '', unit: 'tablet', other: '', legacy: null })).toEqual({ error: 'Add the amount.' })
    expect(planDose({ amount: 'two', unit: 'tablet', other: '', legacy: null })).toEqual({ error: 'Use a number for the amount, like 1 or 0.5.' })
    expect(planDose({ amount: '2', unit: 'other', other: '', legacy: null })).toEqual({ error: 'Type the unit.' })
    expect(planDose({ amount: '2', unit: 'tablet', other: '', legacy: null })).toEqual({ dose: '2 tablets' })
    expect(planDose({ amount: '1', unit: 'scoop', other: '', legacy: null })).toEqual({ dose: '1 scoop' })
    expect(planDose({ amount: '2.5', unit: 'mL', other: '', legacy: null })).toEqual({ dose: '2.5 mL' })
    expect(planDose({ amount: '2', unit: 'other', other: 'puffs', legacy: null })).toEqual({ dose: '2 puffs' })
  })

  it('an older free-text dose stays exactly as written', () => {
    const start = startDose('2 tabs crushed in feed, with breakfast')
    expect(start).toEqual({ amount: '', unit: '', other: '', legacy: '2 tabs crushed in feed, with breakfast' })
    expect(planDose({ ...start })).toEqual({ dose: '2 tabs crushed in feed, with breakfast' })
    expect(planDose({ ...start, amount: '2' })).toEqual({ error: 'Pick a unit.' })
  })

  it('a saved amount + unit opens back in the fields', () => {
    expect(startDose('2 tablets')).toEqual({ amount: '2', unit: 'tablet', other: '', legacy: null })
    expect(startDose('10 mL')).toEqual({ amount: '10', unit: 'mL', other: '', legacy: null })
    expect(formatDose('1', 'tablet')).toBe('1 tablet')
  })
})

describe('a cow-only feeding stays off horse profiles', () => {
  const cowTask = task('cow-am', 'Cow feeding', '06:30', ['cow1'])
  const barnTask = task('am', 'Morning feed', '07:00')
  const cow = horse('cow1', 'Buttercup', { type: 'cow' } as Partial<Horse>)
  const mare = horse('h1', 'Willow')
  const lines: FeedLine[] = [{ ...stamp, id: 'l1', horseId: 'h1', position: 0, text: '[feed] Senior · 2 qt', photos: [] }]
  const feedings: AnimalFeeding[] = [{ ...stamp, id: 'f1', horseId: 'h1', taskId: 'am', grain: formatFeedPicks([{ lineId: 'l1', amount: '' }]), hay: '', supplements: '', medications: '' }]
  const meals: MealItem[] = []

  it('profile sections and sheets leave it out', () => {
    const sections = feedingPlanSections({ animal: mare, tasks: [cowTask, barnTask], lines, feedings, meals })
    expect(sections.map((s) => s.title)).not.toContain('Cow feeding')
    expect(sections.map((s) => s.title)).toContain('Morning feed')
    expect(checkoffFeedLines({ animal: mare, taskId: 'cow-am', feedings, lines, meals })).toEqual([])
    const sheet = todayFeedingGroups({ task: cowTask, animals: [cow, mare], lines, feedings, meals })
    expect(sheet.feeding.map((r) => r.animalId)).not.toContain('h1')
  })
})
