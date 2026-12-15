import { describe, expect, it } from 'vitest'
import { atTime } from './dates'
import { arrangeToday, dueKicker, dueProgress, missedActionLabel, missedDateLabel, missedTitle, upcomingWhen } from './todayBoard'
import type { OpenItem, TodayLists } from './schedule'
import type { BarnEvent, Task } from './types'

function task(partial: Partial<Task> & Pick<Task, 'id' | 'title' | 'kind' | 'time'>): Task {
  return {
    horseIds: [],
    startDate: '2026-12-04',
    repeat: { type: 'daily' },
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
    ...partial,
  }
}

function item(taskRow: Task, date: string, when: OpenItem['when']): OpenItem {
  return {
    task: taskRow,
    date,
    at: atTime(date, taskRow.time),
    openHorseIds: ['*'],
    when,
    med: null,
  }
}

function event(partial: Partial<BarnEvent> & Pick<BarnEvent, 'id' | 'title' | 'date'>): BarnEvent {
  return {
    type: 'show',
    time: '08:00',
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

function lists(partial: Partial<TodayLists> = {}): TodayLists {
  return {
    appointments: [],
    overdueEvents: [],
    overdue: [],
    feeding: [],
    care: [],
    other: [],
    extras: [],
    ...partial,
  }
}

describe('today board', () => {
  const evening = task({ id: 'eve', title: 'Evening feed', kind: 'feeding', time: '17:00' })
  const morning = task({ id: 'am', title: 'Morning feed', kind: 'feeding', time: '07:00' })
  const blankets = task({ id: 'blank', title: 'Blankets', kind: 'care', time: '17:15' })
  const early = task({ id: 'soon', title: 'Morning feed', kind: 'feeding', time: '07:00' })

  it('keeps a missed feeding out of today and puts the soonest chore first', () => {
    const board = arrangeToday(
      lists({
        overdue: [item(evening, '2026-12-04', 'overdue')],
        feeding: [item(morning, '2026-12-05', 'today'), item(early, '2026-12-06', 'within24h')],
        care: [item(blankets, '2026-12-05', 'today')],
        appointments: [event({ id: 'show', title: 'County show', date: '2026-12-07', time: '08:00' })],
        overdueEvents: [event({ id: 'old', title: 'Farrier', date: '2026-12-03', time: '09:00' })],
      }),
    )
    expect(board.missed.map((row) => (row.kind === 'task' ? row.item.task.title : row.event.title))).toEqual([
      'Farrier',
      'Evening feed',
    ])
    expect(board.due.map((row) => row.task.title)).toEqual(['Morning feed', 'Blankets'])
    expect(board.upcoming.map((row) => (row.kind === 'task' ? row.item.task.title : row.event.title))).toEqual([
      'Morning feed',
      'County show',
    ])
    expect(board.due.some((row) => row.date !== '2026-12-05')).toBe(false)
  })

  it('names yesterday as last night and labels the mark button by chore type', () => {
    expect(missedDateLabel('2026-12-04')).toBe('MISSED · FRI, DEC 4')
    expect(missedTitle('Evening feed', '2026-12-04', '2026-12-05')).toBe("Last night's Evening feed")
    expect(missedTitle('Evening feed', '2026-12-03', '2026-12-05')).toBe('Evening feed')
    expect(missedActionLabel('feeding')).toBe('Record as done')
    expect(missedActionLabel('care')).toBe('Record as done')
    expect(upcomingWhen('2026-12-06', '08:00')).toBe('Sun 8:00 AM')
    const morning = item(task({ id: 'am', title: 'Morning feed', kind: 'feeding', time: '07:00' }), '2026-12-06', 'today')
    const evening = item(task({ id: 'pm', title: 'Evening feed', kind: 'feeding', time: '17:00' }), '2026-12-06', 'today')
    morning.at = new Date('2026-12-06T12:00:00')
    evening.at = new Date('2026-12-06T22:00:00')
    const now = new Date('2026-12-06T15:00:00')
    expect(dueKicker(morning, [morning, evening], now)).toBe('Overdue')
    expect(dueKicker(evening, [morning, evening], now)).toBe('Next up')
    expect(dueProgress(2, 1)).toBeCloseTo(1 / 3)
    expect(dueProgress(0, 0)).toBe(1)
  })
})