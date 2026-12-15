import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { MealItem, Task } from './types'
import { defaultFeedTask } from '../data/taskDedupe'
import { planFeedingSchedule, scheduleFromTasks } from '../data/feedingTimes'
import {
  feedingAnimalsLabel,
  isSomeAnimalsFeeding,
  planMealItemSave,
  removeSomeAnimalsFeedingPrompt,
  someAnimalsFeedingSummary,
  someAnimalsFeedings,
} from './someAnimalsFeedings'

function feed(partial: Partial<Task> & Pick<Task, 'id' | 'title' | 'time'>): Task {
  return {
    ...defaultFeedTask({ id: partial.id, title: partial.title, time: partial.time, startDate: '2026-12-13', createdAt: '2026-12-13T17:00:00Z', deviceId: 'phone' }),
    ...partial,
  }
}

const animals = [
  { id: 'copper', name: 'Copper', deletedAt: null },
  { id: 'daisy', name: 'Daisy', deletedAt: null },
  { id: 'cooper', name: 'Cooper', deletedAt: null },
  { id: 'biscuit', name: 'Biscuit', deletedAt: null },
  { id: 'gone', name: 'Gone', deletedAt: '2026-12-01T00:00:00Z' },
]

const morning = feed({ id: 'am', title: 'Morning feed', time: '07:00' })
const evening = feed({ id: 'pm', title: 'Evening feed', time: '19:00' })
const noon = feed({ id: 'noon', title: 'Noon feeding', time: '12:00', horseIds: ['copper', 'daisy', 'cooper', 'biscuit'] })

describe('feedings for some animals', () => {
  it('lists live feedings with animals that repeat daily or on weekdays', () => {
    const rows = someAnimalsFeedings([
      morning,
      evening,
      noon,
      feed({ id: 'wk', title: 'Weekend mash', time: '10:00', horseIds: ['daisy'], repeat: { type: 'weekdays', days: [0, 6] } }),
      feed({ id: 'once', title: 'One day', time: '09:00', horseIds: ['daisy'], repeat: { type: 'dates', dates: ['2026-12-13'] } }),
      feed({ id: 'deleted', title: 'Old lunch', time: '12:30', horseIds: ['daisy'], deletedAt: '2026-12-13T18:00:00Z' }),
      feed({ id: 'chore', title: 'Groom', time: '11:00', horseIds: ['daisy'], kind: 'other' }),
    ])
    expect(rows.map((row) => row.id)).toEqual(['wk', 'noon'])
    expect(isSomeAnimalsFeeding(morning)).toBe(false)
  })

  it('writes the row as name, time, and animals', () => {
    expect(someAnimalsFeedingSummary(noon, animals)).toBe('Noon feeding · 12:00 PM · Copper, Daisy, Cooper, Biscuit')
    expect(feedingAnimalsLabel(feed({ id: 'x', title: 'x', time: '12:00', horseIds: ['gone'] }), animals)).toBe('Some animals')
    expect(
      someAnimalsFeedingSummary(feed({ id: 'wk', title: 'Weekend mash', time: '10:00', horseIds: ['daisy'], repeat: { type: 'weekdays', days: [6, 0] } }), animals),
    ).toBe('Weekend mash · 10:00 AM · Daisy · Sun, Sat')
  })

  it('keeps feedings for some animals out of the whole-barn schedule and its save and delete plan', () => {
    const tasks = [morning, evening, noon]
    expect(scheduleFromTasks(tasks).everyday).toEqual(['07:00', '19:00'])
    // Adding a whole-barn noon time must not reuse, rename, or delete the Noon feeding for some animals.
    const added = planFeedingSchedule({
      schedule: { differentDays: false, everyday: ['07:00', '12:00', '19:00'], byDay: [] },
      existing: tasks,
      today: '2026-12-13',
      now: '2026-12-13T18:00:00Z',
      deviceId: 'phone',
      id: () => 'new-noon',
    })
    expect(added.save.map((row) => row.id)).not.toContain('noon')
    expect(added.deleteIds).not.toContain('noon')
    // Removing the evening time deletes only the whole-barn evening feeding.
    const removed = planFeedingSchedule({
      schedule: { differentDays: false, everyday: ['07:00'], byDay: [] },
      existing: tasks,
      today: '2026-12-13',
      now: '2026-12-13T18:00:00Z',
      deviceId: 'phone',
      id: () => 'unused',
    })
    expect(removed.deleteIds).toEqual(['pm'])
  })

  it('keeps meal rows on edit, adds new ones, and soft-deletes unticked ones', () => {
    const meal = (id: string, horseId: string, lineId: string): MealItem => ({
      id, horseId, taskId: 'noon', lineId, name: lineId, amount: '', unit: '', prep: '',
      createdAt: 'a', updatedAt: 'a', deletedAt: null, syncStatus: 'synced', deviceId: 'phone',
    })
    const writes = planMealItemSave({
      taskId: 'noon',
      existing: [meal('m1', 'copper', 'senior'), meal('m2', 'daisy', 'ultium'), meal('other', 'daisy', 'hay')].map((row) =>
        row.id === 'other' ? { ...row, taskId: 'elsewhere' } : row,
      ),
      picked: [
        { horseId: 'copper', lineId: 'senior', name: 'senior', amount: '2', unit: 'scoops', prep: '' },
        { horseId: 'cooper', lineId: 'coop', name: 'coop', amount: '', unit: '', prep: '' },
      ],
      now: 'now',
      deviceId: 'phone',
      id: () => 'fresh',
    })
    expect(writes.find((row) => row.id === 'm1')).toMatchObject({ amount: '2', unit: 'scoops', deletedAt: null })
    expect(writes.find((row) => row.id === 'fresh')).toMatchObject({ horseId: 'cooper', taskId: 'noon' })
    expect(writes.find((row) => row.id === 'm2')?.deletedAt).toBe('now')
    expect(writes.some((row) => row.id === 'other')).toBe(false)
  })

  it('asks before removing, and uses the new button names', () => {
    expect(removeSomeAnimalsFeedingPrompt('Noon feeding')).toBe('Remove Noon feeding? It leaves Today and this list. Past check-offs stay.')
    const setup = readFileSync(new URL('../screens/BarnSetup.tsx', import.meta.url), 'utf8')
    const schedule = readFileSync(new URL('../ui/FeedingSchedule.tsx', import.meta.url), 'utf8')
    expect(setup).toContain('Add a feeding for some animals')
    expect(setup).toContain('These times are for the whole barn. To feed only some animals, use Add a feeding for some animals.')
    expect(setup).toContain('Feedings for some animals')
    expect(setup).not.toContain('Add daily feeding')
    expect(schedule).toContain('Add a whole-barn time')
    expect(schedule).not.toMatch(/>\s*Add a time\s*</)
    expect(setup).not.toMatch(/famil/i)
  })
})
