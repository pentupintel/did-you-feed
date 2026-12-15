import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { checkoffFeedLines, filledFeedingFields, planAnimalFeedingSaves, todayFeedingGroups, UNSCHEDULED_FEEDING } from './animalFeeding'
import { editorFeedSelection, feedPlanWrites } from './feedMenu'
import type { AnimalFeeding, Horse, MealItem, Task } from './types'

const now = '2026-12-06T12:00:00.000Z'

function animal(partial: Partial<Horse> = {}): Horse {
  return {
    id: 'charlie',
    name: 'Charlie',
    color: 'chestnut',
    notes: '',
    archived: false,
    feed: 'Senior in the morning, hay at night',
    supplements: 'Salt',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

function feeding(partial: Partial<AnimalFeeding> = {}): AnimalFeeding {
  return {
    id: 'row',
    horseId: 'charlie',
    taskId: 'evening',
    grain: '',
    hay: 'Flake of alfalfa',
    supplements: '',
    medications: '',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

describe('legacy feed on Today', () => {
  const morning = chore('morning', [])
  const evening = chore('evening', [])
  const rusty = animal({
    id: 'rusty',
    name: 'Rusty',
    feed: 'Senior',
    supplements: 'Salt',
    sitterNotes: 'Soak the grain.',
    feedByTime: false,
  })

  it('lists old feed text on every feeding that includes the animal', () => {
    const sheet = (task: Task) => todayFeedingGroups({ task, animals: [rusty], lines: [], feedings: [], meals: [] })
    expect(sheet(morning).feeding).toEqual([{ animalId: 'rusty', name: 'Rusty', items: ['Senior', 'Salt'] }])
    expect(sheet(evening).feeding).toEqual([{ animalId: 'rusty', name: 'Rusty', items: ['Senior', 'Salt'] }])
    expect(sheet(morning).unscheduled).toEqual([])
    expect(sheet(chore('cow', ['cow'])).feeding).toEqual([])
  })

  it('labels old feed text when the animal is timed but has no slot rows', () => {
    const timed = animal({ ...rusty, feedByTime: true })
    const sheet = todayFeedingGroups({ task: morning, animals: [timed], lines: [], feedings: [], meals: [] })
    expect(sheet.feeding).toEqual([])
    expect(sheet.unscheduled).toEqual([{ animalId: 'rusty', name: 'Rusty', items: ['Senior', 'Salt'] }])
    expect(UNSCHEDULED_FEEDING).toBe('Not on a feeding yet')
    const loaded = editorFeedSelection({ animal: timed, lines: [], feedings: [], taskIds: ['morning', 'evening'] })
    expect(loaded.byTask).toEqual({})
    expect(
      feedPlanWrites({
        animal: timed,
        lines: [],
        feedings: [],
        taskIds: ['morning', 'evening'],
        deviceId: 'phone',
        now,
        drafts: loaded.drafts,
        feedByTime: true,
        allPicks: loaded.allPicks,
        byTask: loaded.byTask,
        skippedTaskIds: loaded.skippedTaskIds,
      }),
    ).toEqual({ lines: [], feedings: [] })
  })

  it('leaves an animal that already has a meal or a slot row alone', () => {
    const copper = animal({ id: 'copper', name: 'Copper', feed: 'Old text', feedByTime: true, supplements: '' })
    const beet: MealItem = {
      id: 'beet',
      horseId: 'copper',
      taskId: 'evening',
      lineId: null,
      name: 'Beet pulp',
      amount: '1',
      unit: 'cup',
      prep: '',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncStatus: 'local',
      deviceId: 'phone',
    }
    const eveningSheet = todayFeedingGroups({
      task: evening,
      animals: [copper],
      lines: [],
      feedings: [],
      meals: [beet],
    })
    expect(eveningSheet.feeding).toEqual([{ animalId: 'copper', name: 'Copper', items: ['Beet pulp · 1 cup'] }])
    expect(eveningSheet.unscheduled).toEqual([])
    const morningSheet = todayFeedingGroups({
      task: morning,
      animals: [copper],
      lines: [],
      feedings: [],
      meals: [beet],
    })
    expect(morningSheet.feeding).toEqual([])
    expect(morningSheet.unscheduled).toEqual([])
    const slotted = todayFeedingGroups({
      task: morning,
      animals: [copper],
      lines: [],
      feedings: [feeding({ horseId: 'copper', taskId: 'morning', grain: 'Oats', hay: '' })],
      meals: [],
    })
    expect(slotted.feeding).toEqual([{ animalId: 'copper', name: 'Copper', items: ['Oats'] }])
    expect(slotted.unscheduled).toEqual([])
  })
})

function chore(id: string, horseIds: string[]): Task {
  return {
    id,
    title: id === 'evening' ? 'Evening feed' : 'Morning feed',
    kind: 'feeding',
    horseIds,
    time: id === 'evening' ? '19:00' : '07:00',
    startDate: '2026-12-10',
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

describe('feed by time', () => {
  it('uses the single feed until the switch is on, then only the filled fields', () => {
    const shared = animal()
    expect(
      checkoffFeedLines({
        animal: shared,
        taskId: 'evening',
        feedings: [feeding({ grain: 'No grain at night' })],
        lines: [],
      }),
    ).toEqual(['No grain at night', 'Flake of alfalfa'])
    expect(filledFeedingFields(feeding())).toEqual([{ label: 'Hay', value: 'Flake of alfalfa' }])
    expect(
      checkoffFeedLines({
        animal: animal({ feedByTime: true }),
        taskId: 'evening',
        feedings: [feeding()],
        lines: [],
      }),
    ).toEqual(['Flake of alfalfa'])
    expect(
      checkoffFeedLines({
        animal: animal({ feedByTime: true, feed: 'ignored' }),
        taskId: 'morning',
        feedings: [feeding({ medications: 'Bute once a month' })],
        lines: [],
      }),
    ).toEqual([])
  })

  it('keeps a saved per-time row when the fields are cleared, and skips a blank new one', () => {
    const saved = planAnimalFeedingSaves({
      horseId: 'charlie',
      deviceId: 'phone',
      now,
      existing: [feeding({ grain: '12%' })],
      drafts: [
        { id: 'row', taskId: 'evening', grain: '  ', hay: '', supplements: '', medications: '' },
        { id: 'new', taskId: 'morning', grain: '', hay: '', supplements: '', medications: '' },
      ],
    })
    expect(saved).toHaveLength(1)
    expect(saved[0]?.grain).toBe('')
    expect(saved[0]?.deletedAt).toBeNull()
  })

  it('adds the feed_by_time column and a soft-deleted per-chore table', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261206023000_animal_feedings.sql', import.meta.url), 'utf8')
    expect(sql).toContain('feed_by_time boolean not null default false')
    expect(sql).toContain('create table if not exists public.animal_feedings')
    expect(sql).toContain('grain text')
    expect(sql).toContain('hay text')
    expect(sql).toContain('supplements text')
    expect(sql).toContain('medications text')
    expect(sql).toContain('force row level security')
    expect(sql).toContain('revoke delete on table public.animal_feedings from authenticated')
    expect(sql).toContain('task_id uuid not null references public.tasks')
  })
})
