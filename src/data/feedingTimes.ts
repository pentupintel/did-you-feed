import { addDays, atTime, formatTime, minutesOfDay, weekday } from '../domain/dates'
import type { Repeat, Task } from '../domain/types'
import { clockKey, defaultFeedTask, repeatKey, wholeBarnKey } from './taskDedupe'

export const FEED_DAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

export type FeedingSchedule = {
  differentDays: boolean
  /** Times used every day while the switch is off. */
  everyday: string[]
  /** Sunday through Saturday. A day may have no times. */
  byDay: string[][]
}

export function everydaySchedule(morning = '07:00', evening: string | null = '17:00'): FeedingSchedule {
  const everyday = cleanTimes(evening ? [morning, evening] : [morning])
  return { differentDays: false, everyday, byDay: Array.from({ length: 7 }, () => [...everyday]) }
}

export function withDifferentDays(schedule: FeedingSchedule, on: boolean): FeedingSchedule {
  if (!on) return { ...schedule, differentDays: false }
  const everyday = cleanTimes(schedule.everyday)
  return {
    ...schedule,
    differentDays: true,
    everyday,
    byDay: Array.from({ length: 7 }, () => [...everyday]),
  }
}

/** A daily feeding for the whole barn. Named-animal chores stay on the horse. */
export function isWholeBarnDailyFeeding(task: Pick<Task, 'deletedAt' | 'kind' | 'horseIds' | 'repeat'>): boolean {
  if (task.deletedAt) return false
  if (task.kind !== 'feeding') return false
  if (wholeBarnKey(task.horseIds) !== '*') return false
  return repeatKey(task.repeat) === 'daily'
}

export function barnFeedings(tasks: Task[]): Task[] {
  return tasks
    .filter(isWholeBarnDailyFeeding)
    .sort((a, b) => minutesOfDay(a.time) - minutesOfDay(b.time) || a.title.localeCompare(b.title))
}

/** Same chore id. A new time does not create another row. */
export function editedFeeding(task: Task, title: string, time: string): Task {
  return { ...task, id: task.id, title: title.trim(), time }
}

export function newBarnFeeding(input: {
  id: string
  title: string
  time: string
  startDate: string
  createdAt: string
  deviceId: string
}): Task {
  return defaultFeedTask({ ...input, title: input.title.trim() })
}

export function feedingTimeValue(time: string | null): string {
  return clockKey(time) || '07:00'
}

export function hasSameFeedingName(tasks: Task[], title: string): boolean {
  const key = title.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!key) return false
  return barnFeedings(tasks).some((task) => task.title.trim().toLowerCase().replace(/\s+/g, ' ') === key)
}

/** Any feeding can be removed, including the last one. */
export function canRemoveBarnFeeding(_liveCount: number): { ok: true } {
  return { ok: true }
}

/**
 * The times from "When do you feed?" become whole-barn daily chores.
 * Existing chores, including water, do not block them. Nothing else is added.
 */
export function plannedSetupFeeds(input: {
  existing: Task[]
  morning: string
  evening: string | null
  today: string
  now: string
  deviceId: string
  id: (title: string) => string
}): Task[] {
  const wanted = [
    { title: 'Morning feed', time: input.morning },
    ...(input.evening ? [{ title: 'Evening feed', time: input.evening }] : []),
  ]
  const at = new Date(input.now)
  return wanted.map((feed) => {
    const prior = input.existing.find(
      (task) => !task.deletedAt && task.kind === 'feeding' && task.title === feed.title && task.horseIds.length === 0,
    )
    if (prior) return { ...prior, time: feed.time, updatedAt: input.now }
    const alreadyPassed = atTime(input.today, feed.time).getTime() <= at.getTime()
    return defaultFeedTask({
      id: input.id(feed.title),
      title: feed.title,
      time: feed.time,
      startDate: alreadyPassed ? addDays(input.today, 1) : input.today,
      createdAt: input.now,
      deviceId: input.deviceId,
    })
  })
}

export function removeFeedingPrompt(title: string, timeLabel: string): string {
  return `Remove ${title} at ${timeLabel}? This removes that feeding from the daily list.`
}

/** Whole-barn feedings created from the schedule, daily or on chosen weekdays. */
export function isScheduleFeeding(task: Pick<Task, 'deletedAt' | 'kind' | 'horseIds' | 'repeat'>): boolean {
  if (task.deletedAt || task.kind !== 'feeding') return false
  if (wholeBarnKey(task.horseIds) !== '*') return false
  const key = repeatKey(task.repeat)
  return key === 'daily' || key.startsWith('weekdays:')
}

export function scheduleFromTasks(tasks: Task[]): FeedingSchedule {
  const feeds = tasks.filter(isScheduleFeeding).sort((a, b) => minutesOfDay(a.time) - minutesOfDay(b.time))
  if (feeds.length === 0) return everydaySchedule('07:00', null)
  const byDay: string[][] = Array.from({ length: 7 }, () => [])
  for (const task of feeds) {
    const days = task.repeat.type === 'weekdays' ? task.repeat.days : [0, 1, 2, 3, 4, 5, 6]
    const time = clockKey(task.time)
    if (!time) continue
    for (const day of days) {
      if (day >= 0 && day <= 6 && !byDay[day].includes(time)) byDay[day].push(time)
    }
  }
  for (const day of byDay) day.sort((a, b) => minutesOfDay(a) - minutesOfDay(b))
  const everyday = [...new Set(byDay.flat())].sort((a, b) => minutesOfDay(a) - minutesOfDay(b))
  const differentDays = feeds.some((task) => task.repeat.type === 'weekdays')
  return { differentDays, everyday: everyday.length > 0 ? everyday : ['07:00'], byDay }
}

export type FeedingPlan = { save: Task[]; deleteIds: string[] }

/** Turns the schedule into chores. Matching an existing feeding keeps its id so history stays put. */
export function planFeedingSchedule(input: {
  schedule: FeedingSchedule
  existing: Task[]
  today: string
  now: string
  deviceId: string
  id: () => string
}): FeedingPlan {
  const slots = scheduleSlots(input.schedule)
  const pool = input.existing.filter(isScheduleFeeding)
  const used = new Set<string>()
  const save = slots.map((slot) => {
    const prior = takeFeeding(pool, used, slot)
    const occursToday = slot.days === 'daily' || slot.days.includes(weekday(input.today))
    const startDate = feedStartDate(slot.time, input.today, input.now, prior, occursToday)
    const repeat: Repeat = slot.days === 'daily' ? { type: 'daily' } : { type: 'weekdays', days: slot.days }
    if (prior) {
      return { ...prior, title: slot.title, time: slot.time, startDate, repeat, updatedAt: input.now }
    }
    return {
      ...defaultFeedTask({
        id: input.id(),
        title: slot.title,
        time: slot.time,
        startDate,
        createdAt: input.now,
        deviceId: input.deviceId,
      }),
      repeat,
    }
  })
  return { save, deleteIds: pool.filter((task) => !used.has(task.id)).map((task) => task.id) }
}

function scheduleSlots(schedule: FeedingSchedule): { time: string; days: number[] | 'daily'; title: string }[] {
  if (!schedule.differentDays) {
    const times = cleanTimes(schedule.everyday)
    return times.map((time, index) => ({ time, days: 'daily' as const, title: feedTitle(index, times.length, time) }))
  }
  const daysByTime = new Map<string, number[]>()
  schedule.byDay.slice(0, 7).forEach((times, day) => {
    for (const time of cleanTimes(times)) {
      const days = daysByTime.get(time) ?? []
      if (!days.includes(day)) days.push(day)
      daysByTime.set(time, days)
    }
  })
  const times = [...daysByTime.keys()].sort((a, b) => minutesOfDay(a) - minutesOfDay(b))
  return times.map((time, index) => {
    const days = (daysByTime.get(time) ?? []).sort((a, b) => a - b)
    return {
      time,
      days,
      title: feedTitle(index, times.length, time),
    }
  })
}

function feedTitle(index: number, count: number, time: string): string {
  if (index === 0) return 'Morning feed'
  if (index === 1 && count >= 2) return 'Evening feed'
  return `${formatTime(time)} feed`
}

function takeFeeding(pool: Task[], used: Set<string>, slot: { time: string; title: string }): Task | undefined {
  const free = pool.filter((task) => !used.has(task.id))
  const found =
    free.find((task) => task.title === slot.title) ??
    free.find((task) => clockKey(task.time) === slot.time)
  if (found) used.add(found.id)
  return found
}

function feedStartDate(time: string, today: string, now: string, prior: Task | undefined, occursToday: boolean): string {
  const passed = atTime(today, time).getTime() <= new Date(now).getTime()
  if (!prior) return occursToday && passed ? addDays(today, 1) : today
  if (prior.startDate > today) {
    if (!occursToday || passed) return prior.startDate
    return today
  }
  return prior.startDate
}

function cleanTimes(times: string[]): string[] {
  const unique = new Set<string>()
  for (const time of times) {
    const key = clockKey(time)
    if (key) unique.add(key)
  }
  return [...unique].sort((a, b) => minutesOfDay(a) - minutesOfDay(b))
}
