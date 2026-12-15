import { describe, expect, it } from 'vitest'
import { buildDemo } from '../domain/demo'
import { buildToday } from '../domain/schedule'
import { taskOccursOn } from '../../supabase/functions/_shared/whoFedPush'
import { everydaySchedule, planFeedingSchedule, scheduleFromTasks, withDifferentDays, type FeedingSchedule } from './feedingTimes'

const noon = new Date(2026, 11, 5, 12, 0, 0)

function plan(schedule: FeedingSchedule, existing: FeedingSchedule extends never ? never : ReturnType<typeof planFeedingSchedule>['save'] = []) {
  let n = 0
  return planFeedingSchedule({
    schedule,
    existing,
    today: '2026-12-05',
    now: noon.toISOString(),
    deviceId: 'phone',
    id: () => `new-${n++}`,
  })
}

describe('feeding schedule', () => {
  it('keeps signup times every day, and starts a passed morning tomorrow', () => {
    const result = planFeedingSchedule({
      schedule: everydaySchedule('07:00', '17:00'),
      existing: [],
      today: '2026-12-05',
      now: noon.toISOString(),
      deviceId: 'phone',
      id: () => 'created',
    })
    const morning = result.save.find((task) => task.title === 'Morning feed')
    const evening = result.save.find((task) => task.title === 'Evening feed')
    expect(morning?.repeat).toEqual({ type: 'daily' })
    expect(morning?.startDate).toBe('2026-12-06')
    expect(evening?.time).toBe('17:00')
    expect(evening?.startDate).toBe('2026-12-05')
    const demo = buildDemo(noon, 'phone')
    const lists = buildToday({ ...demo, tasks: result.save, events: [], completions: [] }, noon)
    expect(lists.overdue.filter((item) => item.task.kind === 'feeding')).toEqual([])
    expect(lists.feeding.map((item) => item.task.title)).toContain('Evening feed')
    expect(lists.feeding.some((item) => item.task.title === 'Morning feed' && item.when === 'overdue')).toBe(false)
  })

  it('shows a feeding only on the days that have that time', () => {
    const byDay = Array.from({ length: 7 }, () => [] as string[])
    byDay[0] = ['08:00']
    const schedule: FeedingSchedule = { differentDays: true, everyday: ['08:00'], byDay }
    const result = planFeedingSchedule({
      schedule,
      existing: [],
      today: '2026-12-05',
      now: noon.toISOString(),
      deviceId: 'phone',
      id: () => 'sunday',
    })
    expect(result.save).toHaveLength(1)
    expect(result.save[0]?.repeat).toEqual({ type: 'weekdays', days: [0] })
    expect(taskOccursOn(result.save[0]!, '2026-12-05')).toBe(false)
    expect(taskOccursOn(result.save[0]!, '2026-12-06')).toBe(true)
    const demo = buildDemo(noon, 'phone')
    const saturday = buildToday({ ...demo, tasks: result.save, events: [], completions: [] }, noon)
    expect(saturday.feeding).toEqual([])
    expect(saturday.overdue.filter((item) => item.task.kind === 'feeding')).toEqual([])
    const sundayMorning = new Date(2026, 11, 6, 7, 30, 0)
    const sunday = buildToday({ ...demo, tasks: result.save, events: [], completions: [] }, sundayMorning)
    expect(sunday.feeding.map((item) => item.task.time)).toEqual(['08:00'])
  })

  it('updates the same chore when the time changes and drops a removed time', () => {
    const original = plan(everydaySchedule('07:00', '17:00'), [])
    const morning = original.save.find((task) => task.title === 'Morning feed')!
    const shifted = plan(everydaySchedule('08:00', '17:00'), original.save)
    expect(shifted.save.find((task) => task.title === 'Morning feed')?.id).toBe(morning.id)
    expect(shifted.save.find((task) => task.title === 'Morning feed')?.time).toBe('08:00')
    expect(shifted.deleteIds).toEqual([])
    const removed = plan(everydaySchedule('08:00', null), shifted.save)
    expect(removed.save.map((task) => task.title)).toEqual(['Morning feed'])
    expect(removed.deleteIds).toEqual([original.save.find((task) => task.title === 'Evening feed')?.id])
    expect(scheduleFromTasks(shifted.save).differentDays).toBe(false)
    expect(withDifferentDays(everydaySchedule('07:00', '17:00'), true).byDay[0]).toEqual(['07:00', '17:00'])
  })

  it('reads a weekday schedule back with the switch on', () => {
    const byDay = Array.from({ length: 7 }, () => ['07:00'])
    byDay[6] = []
    const saved = plan({ differentDays: true, everyday: ['07:00'], byDay }, []).save
    const again = scheduleFromTasks(saved)
    expect(again.differentDays).toBe(true)
    expect(again.byDay[6]).toEqual([])
    expect(again.byDay[0]).toEqual(['07:00'])
  })
})
