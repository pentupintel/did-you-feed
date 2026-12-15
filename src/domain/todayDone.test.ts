import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { formatFeedPicks } from './feedMenu'
import { choreProgress, finishedTodayCompletions, partialFedLabel } from './schedule'
import type { AnimalFeeding, Completion, Horse, Task } from './types'

const now = '2026-12-06T12:00:00.000Z'

function horse(id: string, feedByTime = false): Horse {
  return {
    id,
    name: id,
    color: 'chestnut',
    notes: '',
    archived: false,
    feedByTime,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
  }
}

function feedingTask(id: string): Task {
  return {
    id,
    title: id === 'evening' ? 'Evening feed' : 'Morning feed',
    kind: 'feeding',
    horseIds: [],
    time: id === 'evening' ? '17:00' : '07:00',
    startDate: '2026-12-01',
    repeat: { type: 'daily' },
    pinToTodayOn: null,
    showOnCalendar: true,
    alerts: true,
    medDays: null,
    dose: null,
    notes: '',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
  }
}

function done(partial: Partial<Completion> & Pick<Completion, 'id' | 'taskId' | 'date' | 'horseIds' | 'createdAt'>): Completion {
  return {
    titleSnapshot: 'Evening feed',
    kindSnapshot: 'feeding',
    horseNamesSnapshot: [],
    waterFilled: false,
    stallsCleaned: false,
    chips: [],
    note: '',
    doseLogged: false,
    doseSnapshot: null,
    medDay: null,
    medTotal: null,
    personId: null,
    personNameSnapshot: 'Janet',
    chipHorses: [],
    photoDataUrl: null,
    updatedAt: partial.createdAt,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

describe('Today does not call a feeding done until every due animal is done', () => {
  const horses = ['maple', 'cinder', 'willow', 'henny', 'charlie'].map((id) => horse(id, id === 'charlie'))
  const tasks = [feedingTask('morning'), feedingTask('evening')]
  const skip: AnimalFeeding = {
    id: 'skip',
    horseId: 'charlie',
    taskId: 'evening',
    grain: formatFeedPicks([], true),
    hay: '',
    supplements: '',
    medications: '',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
  }

  it('keeps a partial feeding on Due, once, and ignores a check-off from another day', () => {
    const rows = [
      done({ id: 'am', taskId: 'morning', date: '2026-12-06', horseIds: [], createdAt: '2026-12-06T12:00:00.000Z' }),
      done({ id: 'pm-1', taskId: 'evening', date: '2026-12-06', horseIds: ['maple', 'cinder', 'willow'], createdAt: '2026-12-06T22:00:00.000Z' }),
      done({ id: 'pm-2', taskId: 'evening', date: '2026-12-06', horseIds: ['henny'], createdAt: '2026-12-06T22:10:00.000Z' }),
      done({
        id: 'yesterday',
        taskId: 'evening',
        date: '2026-12-05',
        horseIds: [],
        createdAt: '2026-12-06T08:38:00.000Z',
        titleSnapshot: 'Evening feed',
      }),
    ]
    const evening = tasks[1]!
    const progress = choreProgress(evening, horses, rows, '2026-12-06', [skip])
    expect(progress).toEqual({ done: 4, total: 4 })
    expect(partialFedLabel({ done: 3, total: 5 }, 'feeding')).toBe('3 of 5 fed')
    expect(partialFedLabel(progress, 'feeding')).toBeNull()
    const openEvening = choreProgress(
      evening,
      horses,
      rows.filter((row) => row.id !== 'pm-2'),
      '2026-12-06',
      [skip],
    )
    expect(partialFedLabel(openEvening, 'feeding')).toBe('3 of 4 fed')
    const finished = finishedTodayCompletions({
      completions: rows.filter((row) => row.id !== 'pm-2'),
      tasks,
      horses,
      feedings: [skip],
      today: '2026-12-06',
    })
    expect(finished.map((row) => row.id)).toEqual(['am'])
    const both = finishedTodayCompletions({ completions: rows, tasks, horses, feedings: [skip], today: '2026-12-06' })
    expect(both.map((row) => row.taskId)).toEqual(['evening', 'morning'])
    expect(both.filter((row) => row.taskId === 'evening')).toHaveLength(1)
    const ordered = finishedTodayCompletions({
      completions: [
        done({ id: 'a', taskId: 'morning', date: '2026-12-06', horseIds: [], createdAt: '2026-12-06T11:40:00.000Z' }),
        done({ id: 'b', taskId: 'evening', date: '2026-12-06', horseIds: [], createdAt: '2026-12-06T15:41:00.000Z' }),
        done({ id: 'c', taskId: 'noon', date: '2026-12-06', horseIds: [], createdAt: '2026-12-06T13:55:00.000Z' }),
      ],
      tasks: [],
      horses: [],
      today: '2026-12-06',
    })
    expect(ordered.map((row) => row.id)).toEqual(['b', 'c', 'a'])
    const add = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    const sheet = add.slice(add.indexOf('export function AddSheet'))
    expect(sheet).toContain('useState(initialDayPickerOpen)')
  })
})
