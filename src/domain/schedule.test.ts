import { describe, expect, it } from 'vitest'
import { buildDemo } from './demo'
import { addDays, calendarDay, localDate, wallClock } from './dates'
import { buildToday, buildUpcoming, calendarChores, choresForAnimal, choresOnDate, dotsForDate, occursOn, openHorseIds, placement, savedTaskMessage } from './schedule'
import type { Snapshot, Task } from './types'

const now = new Date(2026, 11, 2, 20, 0, 0)

function task(partial: Partial<Task> & Pick<Task, 'kind' | 'startDate' | 'repeat'>): Task {
  return {
    id: 't',
    createdAt: '',
    updatedAt: '',
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'd',
    title: 'Chore',
    horseIds: [],
    time: '09:00',
    pinToTodayOn: null,
    showOnCalendar: false,
    alerts: true,
    medDays: null,
    dose: null,
    notes: '',
    ...partial,
  }
}

describe('an animal list', () => {
  it('shows only chores assigned to that animal', () => {
    const cooper = task({ id: 'cooper', kind: 'care', title: 'Cooper groom', startDate: '2026-12-01', repeat: { type: 'daily' }, horseIds: ['cooper'] })
    const barn = task({ id: 'barn', kind: 'feeding', title: 'Morning feed', startDate: '2026-12-01', repeat: { type: 'daily' }, horseIds: [] })
    const chickens = task({ id: 'hens', kind: 'feeding', title: 'Chicken feed', startDate: '2026-12-01', repeat: { type: 'daily' }, horseIds: ['hens'] })
    expect(choresForAnimal([cooper, barn, chickens], 'hens').map((item) => item.title)).toEqual(['Chicken feed'])
  })
})

describe('picked days', () => {
  it('shows the chore on Today and on each picked calendar day, and nowhere else', () => {
    const chore = task({
      kind: 'care',
      title: 'Farrier hold',
      startDate: '2026-12-02',
      endDate: '2026-12-10',
      repeat: { type: 'dates', dates: ['2026-12-02', '2026-12-04', '2026-12-10'] },
    })
    expect(occursOn(chore, '2026-12-02')).toBe(true)
    expect(occursOn(chore, '2026-12-03')).toBe(false)
    expect(occursOn(chore, '2026-12-10')).toBe(true)
    const snap = { tasks: [chore], horses: [], events: [], completions: [] } as unknown as Snapshot
    const lists = buildToday(snap, new Date(2026, 11, 2, 8, 0, 0))
    expect(lists.care.some((item) => item.date === '2026-12-02')).toBe(true)
    expect(choresOnDate(snap, '2026-12-04').map((item) => item.title)).toEqual(['Farrier hold'])
    expect(choresOnDate(snap, '2026-12-03')).toEqual([])
  })

  it('lists a one-time chore and a picked day on the calendar even when the old switch is off', () => {
    const once = task({
      id: 'once',
      kind: 'other',
      title: 'Fence walk',
      startDate: '2026-12-06',
      repeat: { type: 'once' },
      showOnCalendar: false,
    })
    const todayOnly = task({
      id: 'today',
      kind: 'care',
      title: 'Bucket',
      startDate: '2026-12-02',
      endDate: '2026-12-02',
      repeat: { type: 'dates', dates: ['2026-12-02'] },
      showOnCalendar: false,
    })
    const daily = task({
      id: 'daily',
      kind: 'feeding',
      title: 'Morning feed',
      startDate: '2026-12-01',
      repeat: { type: 'daily' },
      showOnCalendar: true,
    })
    const snap = { tasks: [once, todayOnly, daily], horses: [], events: [], completions: [] } as unknown as Snapshot
    expect(choresOnDate(snap, '2026-12-06').map((item) => item.title)).toContain('Fence walk')
    expect(choresOnDate(snap, '2026-12-02').map((item) => item.title)).toEqual(expect.arrayContaining(['Bucket', 'Morning feed']))
    expect(calendarChores(snap, '2026-12-06').map((item) => item.title)).toEqual(expect.arrayContaining(['Fence walk', 'Morning feed']))
    expect(calendarChores(snap, '2026-12-02').map((item) => item.title)).toEqual(expect.arrayContaining(['Bucket', 'Morning feed']))
    expect(calendarChores(snap, '2026-12-03').map((item) => item.title)).toEqual(['Morning feed'])
    const lessons = task({
      id: 'lessons',
      kind: 'care',
      title: 'Lessons',
      startDate: '2026-12-01',
      repeat: { type: 'weekdays', days: [3] },
      showOnCalendar: false,
    })
    const withLessons = { ...snap, tasks: [...snap.tasks, lessons] }
    expect(calendarChores(withLessons, '2026-12-02').map((item) => item.title)).toContain('Lessons')
    expect(calendarChores(withLessons, '2026-12-03').map((item) => item.title)).not.toContain('Lessons')
  })
})

describe('occurs and meds', () => {
  it('runs a daily chore from the start date on', () => {
    const t = task({ kind: 'care', startDate: '2026-12-01', repeat: { type: 'daily' } })
    expect(occursOn(t, '2026-11-30')).toBe(false)
    expect(occursOn(t, '2026-12-01')).toBe(true)
    expect(occursOn(t, '2026-12-05')).toBe(true)
  })

  it('limits a medication to day X of Y and then expires', () => {
    const t = task({
      kind: 'med',
      startDate: '2026-12-01',
      repeat: { type: 'daily' },
      medDays: 7,
      dose: '1 scoop',
    })
    expect(occursOn(t, '2026-11-30')).toBe(false)
    expect(occursOn(t, '2026-12-01')).toBe(true)
    expect(occursOn(t, '2026-12-07')).toBe(true)
    expect(occursOn(t, '2026-12-08')).toBe(false)
  })

  it('respects weekday chores', () => {
    const t = task({
      kind: 'other',
      startDate: '2026-12-01',
      repeat: { type: 'weekdays', days: [1, 3, 5] },
    })
    expect(occursOn(t, '2026-12-02')).toBe(true)
    expect(occursOn(t, '2026-12-03')).toBe(false)
  })
})

describe('today list', () => {
  const snap = buildDemo(now, 'device')

  it('puts yesterday evening feed and an open extra in overdue', () => {
    const lists = buildToday(snap, now)
    expect(lists.overdue.map((i) => i.task.title)).toContain('Evening feed')
    expect(lists.overdue.map((i) => i.task.title)).toContain('Fly spray')
    expect(lists.extras.map((i) => i.task.title)).toContain('Fly spray')
  })

  it('leaves an extra with alerts off off the overdue list and off the red day', () => {
    const today = localDate(now)
    const quiet = task({
      id: 'quiet-extra',
      title: 'Quiet extra',
      kind: 'extra',
      alerts: false,
      startDate: addDays(today, -1),
      time: '12:00',
      repeat: { type: 'daily' },
    })
    const loud = task({
      id: 'loud-extra',
      title: 'Open extra',
      kind: 'extra',
      alerts: true,
      startDate: addDays(today, -1),
      time: '12:00',
      repeat: { type: 'daily' },
    })
    const quietSnap = { ...snap, tasks: [quiet], completions: [] }
    const loudSnap = { ...snap, tasks: [loud], completions: [] }
    expect(buildToday(quietSnap, now).overdue.map((item) => item.task.id)).not.toContain('quiet-extra')
    expect(dotsForDate(quietSnap, addDays(today, -1), today)).not.toContain('red')
    expect(buildToday(loudSnap, now).overdue.map((item) => item.task.title)).toContain('Open extra')
    expect(dotsForDate(loudSnap, addDays(today, -1), today)).toContain('red')
  })

  it('groups feeding, then care, and tags the med with day 3 of 7', () => {
    const lists = buildToday(snap, now)
    expect(lists.feeding.map((i) => i.task.title)).toContain('Morning feed')
    expect(lists.care.map((i) => i.task.title)).toEqual(
      expect.arrayContaining(['Turnout', 'Blankets on Cinder', 'Bute for Maple']),
    )
    const med = lists.care.find((i) => i.task.id === 'demo-bute')
    expect(med?.med).toEqual({ day: 3, total: 7 })
  })

  it('pulls a chore due within 24 hours onto today', () => {
    const soon = task({
      id: 'soon',
      kind: 'care',
      title: 'Night check',
      startDate: '2026-12-03',
      time: '07:00',
      repeat: { type: 'once' },
    })
    const later = task({
      id: 'later',
      kind: 'other',
      title: 'Fence walk',
      startDate: '2026-12-06',
      time: '11:00',
      repeat: { type: 'once' },
    })
    const pinned = { ...later, id: 'pinned', pinToTodayOn: '2026-12-02' }
    const withExtra = {
      ...snap,
      tasks: [...snap.tasks, soon, later, pinned],
    }
    const lists = buildToday(withExtra, now)
    expect(lists.care.some((i) => i.task.id === 'soon' && i.when === 'within24h')).toBe(true)
    expect(lists.other.some((i) => i.task.id === 'later')).toBe(false)
    expect(lists.other.some((i) => i.task.id === 'pinned' && i.when === 'pinned')).toBe(true)
    const daily = task({
      id: 'daily-am',
      kind: 'feeding',
      title: 'Morning feed copy',
      startDate: '2026-11-01',
      time: '07:00',
      repeat: { type: 'daily' },
    })
    const lists2 = buildToday({ ...snap, tasks: [...snap.tasks, daily] }, now)
    const copies = lists2.feeding.filter((i) => i.task.id === 'daily-am')
    expect(copies.map((item) => item.date)).toEqual(['2026-12-02'])
    expect(copies.every((item) => item.when === 'today')).toBe(true)
  })

  it('keeps a feeding open for the horses that are not checked off', () => {
    const open = openHorseIds(
      snap.tasks.find((t) => t.id === 'demo-am')!,
      snap.horses,
      [
        {
          ...snap.completions[0],
          id: 'partial',
          taskId: 'demo-am',
          date: localDate(now),
          horseIds: ['demo-maple'],
          deletedAt: null,
        },
      ],
      localDate(now),
    )
    expect(open).not.toContain('demo-maple')
    expect(open).toContain('demo-cinder')
  })
})

describe('calendar dots', () => {
  const snap = buildDemo(now, 'device')
  const today = localDate(now)

  it('is green when the day was finished and red when a feeding was missed', () => {
    expect(dotsForDate(snap, addDays(today, -3), today)).toEqual(['green'])
    expect(dotsForDate(snap, addDays(today, -1), today)).toContain('red')
  })

  it('leaves future days undotted and marks a missed day red', () => {
    expect(dotsForDate(snap, addDays(today, 4), today)).toEqual([])
    expect(dotsForDate(snap, today, today)).toEqual([])
  })
})

describe('evening hours do not double daily feeds', () => {
  const feeds = [
    task({
      id: 'am',
      kind: 'feeding',
      title: 'Morning feed',
      startDate: '2026-12-01',
      time: '07:00',
      repeat: { type: 'daily' },
    }),
    task({
      id: 'pm',
      kind: 'feeding',
      title: 'Evening feed',
      startDate: '2026-12-01',
      time: '20:00',
      repeat: { type: 'daily' },
    }),
  ]

  function feedingDates(at: Date) {
    const demo = buildDemo(at, 'device')
    const lists = buildToday({ ...demo, tasks: feeds, completions: [], events: [] }, at)
    return lists.feeding.map((item) => `${item.task.id}:${item.date}:${item.when}`)
  }

  it('keeps only today’s daily feeds from 7 PM through midnight', () => {
    for (const at of [
      new Date(2026, 11, 2, 19, 0, 0),
      new Date(2026, 11, 2, 20, 0, 0),
      new Date(2026, 11, 2, 22, 19, 0),
      new Date(2026, 11, 2, 23, 59, 0),
    ]) {
      expect(feedingDates(at).sort()).toEqual(['am:2026-12-02:today', 'pm:2026-12-02:today'])
      const demo = buildDemo(at, 'device')
      const lists = buildToday({ ...demo, tasks: feeds, completions: [], events: [] }, at)
      expect(lists.overdue.filter((item) => item.task.id === 'am').map((item) => item.date)).toEqual(['2026-12-01'])
      expect(lists.feeding.find((item) => item.task.id === 'am' && item.date === '2026-12-02')?.when).toBe('today')
    }
  })

  it('still previews a one-off and the first day of a new daily chore', () => {
    const at = new Date(2026, 11, 2, 22, 19, 0)
    const demo = buildDemo(at, 'device')
    const createdTonight = [
      ...feeds,
      task({
        id: 'first',
        kind: 'feeding',
        title: 'Morning feed',
        startDate: '2026-12-03',
        time: '07:00',
        repeat: { type: 'daily' },
      }),
      task({
        id: 'once',
        kind: 'care',
        title: 'Night check',
        startDate: '2026-12-03',
        time: '07:00',
        repeat: { type: 'once' },
      }),
    ]
    const lists = buildToday({ ...demo, tasks: createdTonight, completions: [], events: [] }, at)
    expect(lists.feeding.filter((item) => item.task.id === 'am').map((item) => item.date)).toEqual(['2026-12-02'])
    expect(lists.feeding.filter((item) => item.task.id === 'first').map((item) => `${item.date}:${item.when}`)).toEqual([
      '2026-12-03:within24h',
    ])
    expect(lists.care.filter((item) => item.task.id === 'once').map((item) => `${item.date}:${item.when}`)).toEqual([
      '2026-12-03:within24h',
    ])
    const upcoming = buildUpcoming({ ...demo, tasks: feeds, completions: [], events: [] }, at)
    expect(upcoming.some((row) => row.task?.task.id === 'am' && row.date === '2026-12-03')).toBe(true)
  })

  it('uses the New York calendar day after UTC has rolled to the next date', () => {
    const instant = new Date('2026-12-03T03:19:00.000Z')
    expect(calendarDay(instant, 'UTC')).toBe('2026-12-03')
    expect(calendarDay(instant, 'America/New_York')).toBe('2026-12-02')
    const phone = wallClock(instant, 'America/New_York')
    expect(localDate(phone)).toBe('2026-12-02')
    expect(phone.getHours()).toBe(22)
    expect(feedingDates(phone).sort()).toEqual(['am:2026-12-02:today', 'pm:2026-12-02:today'])
  })
})

describe('24-hour placement', () => {
  it('treats a tomorrow morning feed as automatic and a far chore as optional', () => {
    const morning = task({
      kind: 'feeding',
      startDate: '2026-12-01',
      time: '07:00',
      repeat: { type: 'daily' },
    })
    const far = task({
      kind: 'other',
      startDate: '2026-12-08',
      time: '11:00',
      repeat: { type: 'once' },
    })
    expect(placement(morning, now).autoOnToday).toBe(true)
    expect(placement(far, now).autoOnToday).toBe(false)
    expect(placement({ ...far, kind: 'extra', alerts: true }, now).autoOnToday).toBe(false)
    expect(placement({ ...far, kind: 'extra', alerts: false }, now).autoOnToday).toBe(false)
  })

  it('says when a saved task shows on Today, using the same 24-hour rule', () => {
    const tonight = task({ kind: 'feeding', startDate: '2026-12-02', time: '21:00', repeat: { type: 'once' } })
    expect(savedTaskMessage(tonight, now)).toBe("Saved. It's on Today.")
    const later = task({ kind: 'other', startDate: '2026-12-04', time: '20:00', repeat: { type: 'once' } })
    expect(savedTaskMessage(later, now)).toBe('Saved. It shows on Today tomorrow at 8:00 PM.')
    const sunday = task({ kind: 'other', startDate: '2026-12-06', time: '20:00', repeat: { type: 'once' }, showOnCalendar: true })
    expect(savedTaskMessage(sunday, now)).toBe('Saved. It shows on Today Sat at 8:00 PM. Also on Calendar.')
    const first = task({ kind: 'feeding', startDate: '2026-12-04', time: '07:00', repeat: { type: 'daily' } })
    expect(savedTaskMessage(first, now)).toBe('Saved. It shows on Today tomorrow at 7:00 AM.')
    const weekly = task({ kind: 'care', startDate: '2026-12-01', time: '20:00', repeat: { type: 'weekdays', days: [0] } })
    expect(savedTaskMessage(weekly, now)).toBe('Saved. It shows on Today Sun at 12:00 AM.')
    expect(placement(later, now).autoOnToday).toBe(false)
  })
})
