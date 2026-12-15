import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildDemo } from '../domain/demo'
import { buildToday } from '../domain/schedule'
import type { Task } from '../domain/types'
import { plannedSetupFeeds } from './feedingTimes'

const at = new Date(2026, 11, 5, 12, 1, 0)

function water(title: string): Task {
  return {
    id: title,
    title,
    kind: 'care',
    horseIds: [],
    time: null,
    startDate: '2026-12-05',
    repeat: { type: 'daily' },
    pinToTodayOn: null,
    showOnCalendar: false,
    alerts: true,
    medDays: null,
    dose: null,
    notes: '',
    createdAt: at.toISOString(),
    updatedAt: at.toISOString(),
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
  }
}

describe('onboarding feed times', () => {
  it('turns the setup times into today feedings and adds no water chores', () => {
    const tasks = plannedSetupFeeds({
      existing: [],
      morning: '07:00',
      evening: '17:00',
      today: '2026-12-05',
      now: at.toISOString(),
      deviceId: 'phone',
      id: (title) => title,
    })
    expect(tasks.map((task) => `${task.title} ${task.time} ${task.startDate}`)).toEqual([
      'Morning feed 07:00 2026-12-06',
      'Evening feed 17:00 2026-12-05',
    ])
    const demo = buildDemo(at, 'phone')
    const lists = buildToday(
      {
        ...demo,
        horses: [{ ...demo.horses[0]!, id: 'wrangler', name: 'Wrangler' }],
        tasks,
        events: [],
        completions: [],
      },
      at,
    )
    expect(lists.overdue.filter((item) => item.task.kind === 'feeding')).toEqual([])
    expect(lists.feeding.some((item) => item.task.title === 'Evening feed' && item.date === '2026-12-05')).toBe(true)
    expect(lists.feeding.some((item) => item.task.title === 'Morning feed' && item.when === 'overdue')).toBe(false)
    expect(lists.care).toEqual([])
    expect(tasks.some((task) => /water/i.test(task.title))).toBe(false)
  })

  it('still saves the feedings when water chores are already on the list', () => {
    const tasks = plannedSetupFeeds({
      existing: [water('Water bucket'), water('Water troughs')],
      morning: '08:30',
      evening: null,
      today: '2026-12-05',
      now: at.toISOString(),
      deviceId: 'phone',
      id: (title) => title,
    })
    expect(tasks.map((task) => task.title)).toEqual(['Morning feed'])
    expect(tasks[0]?.time).toBe('08:30')
  })

  it('saves the feedings before the barn is shared, and does not auto-add water', () => {
    const setup = readFileSync(new URL('../screens/Onboarding.tsx', import.meta.url), 'utf8')
    const app = readFileSync(new URL('../state/BarnContext.tsx', import.meta.url), 'utf8')
    const today = readFileSync(new URL('../screens/Today.tsx', import.meta.url), 'utf8')
    const sheet = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    expect(setup.indexOf('ensureFeedingSchedule')).toBeLessThan(setup.indexOf('connectBarn'))
    expect(setup).toContain('FeedingScheduleEditor')
    expect(app).not.toContain('ensureWaterChores')
    expect(today).toContain('card-edit')
    expect(sheet).toContain('WATER_CHORES')
    expect(sheet).toContain('Delete')
    expect(sheet).toContain('Past check-offs stay')
  })
})
