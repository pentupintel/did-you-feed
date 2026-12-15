import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { calendarDayBoard, dayMarks, groupUpcomingAppointments, setupGaps, subscriptionLine, upcomingAppointments, weekDates, weekHeading } from './calendarMarks'
import { formatAppointmentHeading, formatCompactDate, formatMonthTitle } from './dates'
import { buildUpcoming, finishedTodayCompletions } from './schedule'
import { buildDemo } from './demo'
import type { BarnEvent, Completion, Horse, Snapshot, Task } from './types'

describe('calendar marks', () => {
  it('uses a rolling week and brand shapes, with red and green only for care', () => {
    expect(weekDates('2026-12-10')).toEqual([
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
    ])
    const screen = readFileSync(new URL('../screens/CalendarScreen.tsx', import.meta.url), 'utf8')
    expect(screen).toContain('Month')
    expect(screen).toContain('Week')
    expect(screen).toContain('Day')
    expect(screen).toContain('mark-feed')
    expect(screen).toContain('Previous')
    expect(screen).toContain('Hide Appointments')
    expect(screen).toContain('Day view')
    expect(screen).toContain('Due (')
    expect(screen).toContain('Done (')
    expect(screen).toContain('Missed (')
    expect(screen).toContain('Open tasks')
    expect(screen).toContain('Day complete')
    expect(screen).toContain('Upcoming appointments')
    expect(screen).toContain('<BackButton')
    expect(screen.match(/<BackButton/g)?.length).toBeGreaterThanOrEqual(2)
    expect(screen).not.toContain('#c26a1a')
    expect(screen).not.toContain('gold')
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    expect(css).toContain('.calendar-screen .cal-seg button.on')
    expect(css).toContain('#990a14')
    expect(css).toContain('#6b8e4e')
    expect(css).toContain('#F1D3B2')
    expect(css).toContain('#fffdf6')
    expect(weekHeading('2026-12-10')).toEqual({
      title: 'Next 7 days',
      range: 'Thu, Dec 10 to Wed, Dec 16',
    })
    expect(formatMonthTitle(2026, 11)).toBe('December 2026')
    expect(formatCompactDate('2026-12-10')).toBe('Thu, Dec 10')
    expect(formatAppointmentHeading('2026-12-11')).toBe('FRI, DEC 11')
  })

  it('puts an open past chore on Missed and a covered server day on Done', () => {
    const feed = chore()
    feed.id = 'feed'
    feed.title = 'Morning feed'
    feed.kind = 'feeding'
    feed.time = '07:00'
    feed.startDate = '2026-12-09'
    feed.repeat = { type: 'daily' }
    feed.alerts = true
    feed.horseIds = []
    feed.notes = ''
    const now = new Date(2026, 11, 10, 12)
    const today = calendarDayBoard(barn({ tasks: [feed] }), '2026-12-10', now, true)
    expect(today.missed.map((row) => row.date)).toEqual(['2026-12-09'])
    expect(today.due.map((row) => row.detail)).toEqual(['7:00 AM · Feeding · Whole barn'])
    expect(today.done).toEqual([])
    const yesterday = calendarDayBoard(barn({ tasks: [feed] }), '2026-12-09', now)
    expect(yesterday.missed).toHaveLength(1)
    expect(yesterday.due).toEqual([])
    const finished = calendarDayBoard(barn({
      tasks: [feed],
      completions: [{ id: 'done', taskId: 'feed', date: '2026-12-09', horseIds: [], deletedAt: null } as Completion],
    }), '2026-12-09', now)
    expect(finished.done).toHaveLength(1)
    expect(finished.done[0]?.detail).toBe('7:00 AM · Feeding · Whole barn')
    expect(finished.missed).toEqual([])
    const ahead = calendarDayBoard(barn({ tasks: [feed] }), '2026-12-11', now)
    expect(ahead.due).toHaveLength(1)
    expect(ahead.missed).toEqual([])
    const groups = groupUpcomingAppointments([
      event({ id: 'vet', date: '2026-12-11', type: 'vet', title: 'Vet' }),
      event({ id: 'farrier', date: '2026-12-11', type: 'farrier', title: 'Farrier', time: '15:00' }),
    ], '2026-12-10')
    expect(groups.map((group) => group.label)).toEqual(['FRI, DEC 11'])
    expect(groups[0]?.events.map((row) => row.id)).toEqual(['vet', 'farrier'])
  })

  it('names an appointment and keeps past ones collapsed', () => {
    const visit = event({ id: 'vet', date: '2026-12-12', type: 'vet', title: 'Vet' })
    const old = event({ id: 'old', date: '2026-12-01', type: 'farrier', title: 'Farrier' })
    const list = upcomingAppointments([visit, old], '2026-12-10')
    expect(list.upcoming.map((row) => row.id)).toEqual(['vet'])
    expect(list.past.map((row) => row.id)).toEqual(['old'])
  })

  it('does not count a water receipt as done', () => {
    const task = chore()
    const horse = animal()
    const receipt: Completion = {
      id: 'water',
      taskId: task.id,
      date: '2026-12-10',
      horseIds: [],
      titleSnapshot: 'Water',
      kindSnapshot: 'care',
      horseNamesSnapshot: [],
      waterFilled: false,
      stallsCleaned: false,
      chips: [],
      note: 'Water troughs: on 4:00 PM by Janet, off 4:35 PM by John',
      doseLogged: false,
      doseSnapshot: null,
      medDay: null,
      medTotal: null,
      personId: null,
      personNameSnapshot: 'Janet',
      createdAt: '2026-12-10T21:00:00.000Z',
      updatedAt: '2026-12-10T21:00:00.000Z',
      deletedAt: null,
      syncStatus: 'local',
      deviceId: 'phone',
    }
    expect(finishedTodayCompletions({
      completions: [receipt],
      tasks: [task],
      horses: [horse],
      today: '2026-12-10',
    })).toEqual([])
  })

  it('puts tomorrow morning on the look-ahead', () => {
    const at = new Date(2026, 11, 2, 19, 0, 0)
    const demo = buildDemo(at, 'device')
    const upcoming = buildUpcoming(demo, at)
    expect(upcoming.some((row) => row.date === '2026-12-03')).toBe(true)
  })

  it('describes a cancel that has not happened yet, and lists setup gaps', () => {
    const line = subscriptionLine({
      status: 'active',
      currentPeriodEnd: '2027-01-15T05:00:00.000Z',
      cancelAtPeriodEnd: true,
    })
    expect(line.title).toMatch(/Cancels/)
    expect(line.detail).toMatch(/will not renew/)
    expect(line.detail).not.toMatch(/canceled/i)
    const gaps = setupGaps({
      animals: [{ id: 'a', name: 'Dot', vetName: '', vetPhone: '' }],
      mealItems: [],
      feedings: [],
    })
    expect(gaps.join(' ')).toMatch(/no meal/)
    expect(gaps.join(' ')).toMatch(/no vet/)
    const setup = readFileSync(new URL('../screens/BarnSetup.tsx', import.meta.url), 'utf8')
    const home = setup.slice(setup.indexOf('<BackButton label="Today"'), setup.indexOf("section === 'feeding'"))
    expect(home.indexOf('<BackButton')).toBeLessThan(home.indexOf('Feeding schedule'))
    expect(home.indexOf('Feeding schedule')).toBeLessThan(home.indexOf('Still to set'))
    expect(home.indexOf('People & Access')).toBeLessThan(home.indexOf('Still to set'))
    expect(home.indexOf('Barn settings')).toBeLessThan(home.indexOf('Still to set'))
    const quiet = dayMarks(buildDemo(new Date(2026, 11, 10, 12), 'device'), '2026-12-20', '2026-12-10')
    expect(quiet.care).toBeNull()
  })
})

function barn(partial: Partial<Snapshot>): Snapshot {
  return {
    horses: [],
    people: [],
    tasks: [],
    events: [],
    completions: [],
    chips: [],
    assignments: [],
    ...partial,
  } as Snapshot
}

function event(partial: Partial<BarnEvent> & Pick<BarnEvent, 'id' | 'date' | 'type' | 'title'>): BarnEvent {
  return {
    time: '14:00',
    horseIds: [],
    notes: '',
    attended: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

function chore(): Task {
  return {
    id: 'water',
    title: 'Water',
    kind: 'care',
    horseIds: [],
    time: '16:00',
    startDate: '2026-12-10',
    repeat: { type: 'once' },
    pinToTodayOn: null,
    showOnCalendar: false,
    alerts: true,
    medDays: null,
    dose: null,
    notes: '',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
  }
}

function animal(): Horse {
  return {
    id: 'dot',
    name: 'Dot',
    color: 'chestnut',
    notes: '',
    archived: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
  }
}
