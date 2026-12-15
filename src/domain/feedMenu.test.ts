import { describe, expect, it } from 'vitest'
import { feedingChoresForAnimal, feedingPlanMessage, feedingPlanSections } from './animalFeeding'
import {
  editorAsideLabels,
  editorFeedSelection,
  editorSlotLabels,
  feedItemLabel,
  feedPlanWrites,
  mealEditsToSave,
  mealSlotLabel,
  itemsForFeeding,
  masterItems,
  mealsForAnimal,
  mealsForFeeding,
  parseFeedPicks,
  planFeedingPickRows,
  textCovered,
  unscheduledForAnimal,
} from './feedMenu'
import type { AnimalFeeding, FeedLine, Horse, MealItem, Task } from './types'

const now = '2026-12-06T12:00:00.000Z'

function animal(partial: Partial<Horse> = {}): Horse {
  return {
    id: 'jasmin',
    name: 'Jasmin',
    type: 'dog',
    color: 'bay',
    notes: '',
    archived: false,
    feed: '',
    supplements: '',
    feedByTime: false,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

function line(partial: Partial<FeedLine> & Pick<FeedLine, 'id' | 'text'>): FeedLine {
  return {
    horseId: 'jasmin',
    position: 0,
    photos: [{ slot: 0, dataUrl: null, path: 'bag.jpg' }],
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
    horseId: 'jasmin',
    taskId: 'evening',
    grain: 'Purina Equine Senior',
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

describe('feed menu mapping', () => {
  it('keeps feed lines as the master list and skips hidden notes that repeat them', () => {
    const items = masterItems({
      animal: animal({ feedByTime: false, feed: 'Purina Equine Senior' }),
      lines: [line({ id: 'senior', text: 'Purina Equine Senior', position: 0 }), line({ id: 'beet', text: 'Beet pulp', position: 1 })],
      feedings: [feeding(), feeding({ id: 'am', taskId: 'morning', grain: 'Purina Equine Senior', hay: '' })],
    })
    expect(items.map((item) => item.name)).toEqual(['Purina Equine Senior', 'Beet pulp', 'Flake of alfalfa'])
    expect(items.find((item) => item.name === 'Flake of alfalfa')?.taskIds).toEqual(['evening'])
    expect(items.find((item) => item.id === 'senior')?.photos).toEqual([{ slot: 0, dataUrl: null, path: 'bag.jpg' }])
    expect(textCovered('Purina Equine Senior', [{ name: 'Purina Equine Senior' }])).toBe(true)
  })

  it('maps morning and evening notes only when there is no feed line, without duplicating them', () => {
    const items = masterItems({
      animal: animal({ feed: 'Pasture', supplements: 'Salt' }),
      lines: [],
      feedings: [
        feeding({ taskId: 'morning', grain: 'Senior', hay: '', supplements: '', medications: 'Bute' }),
        feeding({ id: 'pm', taskId: 'evening', grain: 'Senior', hay: 'Alfalfa', supplements: '', medications: '' }),
      ],
    })
    expect(items.map((item) => item.name)).toEqual(['Pasture', 'Salt', 'Senior', 'Bute', 'Alfalfa'])
    expect(items.find((item) => item.name === 'Senior')?.taskIds).toEqual(['morning'])
    expect(items.find((item) => item.name === 'Salt')?.kind).toBe('supplement')
  })

  it('uses a saved feeding selection and an amount override', () => {
    const lines = [line({ id: 'senior', text: '[feed] Purina Equine Senior · 2 qt' })]
    const picks = JSON.stringify({ feedPicks: [{ lineId: 'senior', amount: '3 qt' }] })
    const shown = itemsForFeeding({
      animal: animal({ feedByTime: true }),
      taskId: 'evening',
      lines,
      feedings: [feeding({ grain: picks, hay: 'not shown' })],
    })
    expect(shown.map((item) => `${item.name} · ${item.amount}`)).toEqual(['Purina Equine Senior · 3 qt'])
    const shared = itemsForFeeding({
      animal: animal({ feedByTime: false }),
      taskId: 'morning',
      lines,
      feedings: [feeding({ taskId: 'evening', grain: picks, hay: '' })],
    })
    expect(shared.map((item) => item.amount)).toEqual(['3 qt'])
    const rows = planFeedingPickRows({
      horseId: 'jasmin',
      deviceId: 'phone',
      now,
      existing: [],
      taskIds: ['morning', 'evening'],
      feedByTime: false,
      allPicks: [{ lineId: 'senior', amount: '' }],
      byTask: {},
    })
    expect(rows).toHaveLength(2)
    expect(parseFeedPicks(rows[0]?.grain)).toEqual([{ lineId: 'senior', amount: '' }])
    expect(rows.map((row) => row.taskId)).toEqual(['morning', 'evening'])
  })

  it('keeps another animal’s meal off this profile', () => {
    const copper = animal({ id: 'copper', name: 'Copper', feed: '', supplements: '' })
    const cowMeal = meal({ id: 'cow-meal', horseId: 'cow', taskId: 'cow-breakfast', name: 'Cow mash' })
    const copperMeal = meal({ id: 'copper-meal', horseId: 'copper', taskId: 'morning', name: 'Copper oats' })
    const blank = meal({ id: 'blank', horseId: '', taskId: 'morning', name: 'Nobody' })
    const tasks = [chore('morning', []), chore('cow-breakfast', ['cow'])]
    expect(feedingChoresForAnimal(tasks, 'copper').map((task) => task.id)).toEqual(['morning'])
    expect(mealsForAnimal([cowMeal, copperMeal, blank], 'copper').map((row) => row.id)).toEqual(['copper-meal'])
    expect(mealsForFeeding({ animalId: 'copper', taskId: 'morning', meals: [cowMeal, copperMeal] }).map((row) => row.id)).toEqual(['copper-meal'])
    const shown = itemsForFeeding({
      animal: copper,
      taskId: 'morning',
      lines: [],
      feedings: [],
      meals: [cowMeal, copperMeal, meal({ id: 'pm', horseId: 'copper', taskId: 'evening', name: 'Night mash' })],
    })
    expect(shown.map((item) => item.name)).toEqual(['Copper oats'])
    const plan = feedingPlanSections({
      animal: copper,
      tasks,
      lines: [],
      feedings: [],
      meals: [cowMeal, copperMeal],
    })
    expect(plan.map((section) => section.title)).toEqual(['Morning feed'])
    expect(plan[0]?.lines).toEqual(['Copper oats'])
  })

  it('keeps morning to morning items, and leaves an unscheduled medication out of the slot', () => {
    const copper = animal({ id: 'copper', name: 'Copper', feedByTime: true, feed: '', supplements: 'Bute' })
    const notes = [
      feeding({ id: 'am', horseId: 'copper', taskId: 'morning', grain: 'Oats', hay: '', supplements: '', medications: '' }),
      feeding({ id: 'pm', horseId: 'copper', taskId: 'evening', grain: 'Night hay', hay: '', supplements: '', medications: 'Evening med' }),
    ]
    expect(itemsForFeeding({ animal: copper, taskId: 'morning', lines: [], feedings: notes }).map((item) => item.name)).toEqual(['Oats'])
    expect(itemsForFeeding({ animal: copper, taskId: 'evening', lines: [], feedings: notes }).map((item) => item.name)).toEqual([
      'Night hay',
      'Evening med',
    ])
    expect(unscheduledForAnimal({ animal: copper, lines: [], feedings: notes }).map((item) => item.name)).toEqual(['Bute'])
    const labels = editorSlotLabels({
      items: [
        { id: 'oats', name: 'Oats', amount: '', taskIds: ['morning'] },
        { id: 'hay', name: 'Night hay', amount: '', taskIds: ['evening'] },
        { id: 'bute', name: 'Bute', amount: '', taskIds: null },
      ],
      taskId: 'morning',
      picks: null,
      feedByTime: true,
    })
    expect(labels).toEqual(['Oats'])
    expect(
      editorAsideLabels({
        items: [
          { id: 'oats', name: 'Oats', amount: '', taskIds: ['morning'] },
          { id: 'bute', name: 'Bute', amount: '', taskIds: null },
        ],
        feedByTime: true,
        allPicks: null,
        taskPicks: {},
      }),
    ).toEqual([{ title: 'Not on a feeding yet', labels: ['Bute'] }])
  })

  it('does not copy an evening-only item onto morning when one plan is shared', () => {
    const copper = animal({ id: 'copper', name: 'Copper', feedByTime: false, feed: '', supplements: 'Bute' })
    const picks = JSON.stringify({
      feedPicks: [
        { lineId: 'oats', amount: '' },
        { lineId: 'legacy-evening-grain', amount: '' },
      ],
    })
    const feedings = [
      feeding({ id: 'plan', horseId: 'copper', taskId: 'morning', grain: picks, hay: '', supplements: '', medications: '' }),
      feeding({ id: 'pm', horseId: 'copper', taskId: 'evening', grain: 'Night hay', hay: '', supplements: '', medications: '' }),
    ]
    const lines = [line({ id: 'oats', horseId: 'copper', text: 'Oats' })]
    expect(itemsForFeeding({ animal: copper, taskId: 'morning', lines, feedings }).map((item) => item.name)).toEqual(['Oats'])
    expect(unscheduledForAnimal({ animal: copper, lines, feedings }).map((item) => item.name)).toEqual(['Bute'])
    expect(feedingPlanMessage(true, 0)).toBe('loading')
    expect(feedingPlanMessage(false, 0)).toBe('empty')
    expect(feedingPlanMessage(false, 1)).toBe('ready')
  })
})

function meal(partial: Partial<MealItem> & Pick<MealItem, 'id' | 'horseId' | 'taskId' | 'name'>): MealItem {
  return {
    lineId: null,
    amount: '',
    unit: '',
    prep: '',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

describe('meal rows in the editor', () => {
  it('shows a meal on its slot and writes nothing until it is edited', () => {
    const copper = animal({ id: 'copper', name: 'Copper', feedByTime: true, feed: '', supplements: '' })
    const beet = meal({ id: 'beet', horseId: 'copper', taskId: 'evening', name: 'Beet pulp', amount: '1', unit: 'cup' })
    expect(mealSlotLabel(beet)).toBe('Beet pulp · 1 cup')
    expect(mealsForFeeding({ animalId: 'copper', taskId: 'evening', meals: [beet] }).map(mealSlotLabel)).toEqual(['Beet pulp · 1 cup'])
    expect(mealsForFeeding({ animalId: 'copper', taskId: 'morning', meals: [beet] })).toEqual([])
    const loaded = editorFeedSelection({ animal: copper, lines: [], feedings: [], taskIds: ['morning', 'evening'] })
    expect(loaded.byTask).toEqual({})
    expect(
      feedPlanWrites({
        animal: copper,
        lines: [],
        feedings: [],
        taskIds: ['morning', 'evening'],
        deviceId: 'phone',
        now,
        drafts: loaded.drafts,
        feedByTime: true,
        allPicks: null,
        byTask: {},
        skippedTaskIds: [],
      }),
    ).toEqual({ lines: [], feedings: [] })
    expect(mealEditsToSave([beet], [beet])).toEqual([])
    const edited = mealEditsToSave([beet], [{ ...beet, name: 'Beet pulp soaked' }])
    expect(edited).toHaveLength(1)
    expect(edited[0]?.id).toBe('beet')
    expect(edited[0]?.name).toBe('Beet pulp soaked')
    expect(edited[0]?.taskId).toBe('evening')
    expect(mealEditsToSave([beet], [])).toEqual([])
    expect(mealEditsToSave([beet], [meal({ id: 'new', horseId: 'copper', taskId: 'evening', name: 'Extra' })])).toEqual([])
  })
})

describe('no-change profile save', () => {
  const tasks = [feedingTask('morning', 'Morning feed', '07:00'), feedingTask('evening', 'Evening feed', '19:00')]

  it('keeps a legacy timed animal on the same feedings', () => {
    const maple = animal({ id: 'maple', name: 'Maple', feedByTime: true, feed: '', supplements: '' })
    const feedings = [
      feeding({ id: 'am', horseId: 'maple', taskId: 'morning', grain: 'Senior', hay: 'Flake', supplements: '', medications: '' }),
      feeding({ id: 'pm', horseId: 'maple', taskId: 'evening', grain: '', hay: 'Night hay', supplements: 'Salt', medications: 'Bute' }),
    ]
    const before = todayBoard(maple, tasks, [], feedings, [])
    expect(before).toEqual({
      morning: ['Senior', 'Flake'],
      evening: ['Night hay', 'Salt', 'Bute'],
    })
    const loaded = editorFeedSelection({ animal: maple, lines: [], feedings, taskIds: ['morning', 'evening'] })
    expect(loaded.byTask.morning?.map((pick) => pick.lineId)).toEqual(['legacy-morning-grain', 'legacy-morning-hay'])
    expect(loaded.byTask.evening?.map((pick) => pick.lineId)).toEqual([
      'legacy-evening-hay',
      'legacy-evening-supplements',
      'legacy-evening-medications',
    ])
    const planned = saveLoaded(maple, [], feedings, ['morning', 'evening'], loaded)
    expect(planned).toEqual({ lines: [], feedings: [] })
    expect(todayBoard(maple, tasks, [], feedings, [])).toEqual(before)
    expect(unscheduledForAnimal({ animal: maple, lines: [], feedings }).map((item) => item.name)).toEqual([])
  })

  it('keeps a legacy untimed animal on the same feedings', () => {
    const maple = animal({ id: 'maple', name: 'Maple', feedByTime: false, feed: 'Pasture', supplements: 'Salt' })
    const feedings = [
      feeding({ id: 'am', horseId: 'maple', taskId: 'morning', grain: 'Senior', hay: '', supplements: '', medications: '' }),
      feeding({ id: 'pm', horseId: 'maple', taskId: 'evening', grain: '', hay: 'Alfalfa', supplements: '', medications: '' }),
    ]
    const before = todayBoard(maple, tasks, [], feedings, [])
    expect(before).toEqual({ morning: ['Senior'], evening: ['Alfalfa'] })
    const loaded = editorFeedSelection({ animal: maple, lines: [], feedings, taskIds: ['morning', 'evening'] })
    expect(loaded.allPicks).toBeNull()
    expect(loaded.byTask).toEqual({})
    const planned = saveLoaded(maple, [], feedings, ['morning', 'evening'], loaded)
    expect(planned).toEqual({ lines: [], feedings: [] })
    expect(todayBoard(maple, tasks, [], feedings, [])).toEqual(before)
    expect(unscheduledForAnimal({ animal: maple, lines: [], feedings }).map((item) => item.name)).toEqual(['Pasture', 'Salt'])
  })

  it('keeps a modern meal plan on the same feedings', () => {
    const maple = animal({ id: 'maple', name: 'Maple', feedByTime: true, feed: '', supplements: '' })
    const lines = [line({ id: 'oats', horseId: 'maple', text: 'Oats' })]
    const picks = JSON.stringify({ feedPicks: [{ lineId: 'oats', amount: '' }] })
    const feedings = [
      feeding({ id: 'am', horseId: 'maple', taskId: 'morning', grain: picks, hay: '', supplements: '', medications: '' }),
    ]
    const meals = [
      meal({ id: 'beet', horseId: 'maple', taskId: 'evening', name: 'Beet pulp' }),
      meal({ id: 'cow', horseId: 'cow', taskId: 'morning', name: 'Cow mash' }),
    ]
    const before = todayBoard(maple, tasks, lines, feedings, meals)
    expect(before).toEqual({ morning: ['Oats'], evening: ['Beet pulp'] })
    const loaded = editorFeedSelection({ animal: maple, lines, feedings, taskIds: ['morning', 'evening'] })
    expect(loaded.byTask.morning?.map((pick) => pick.lineId)).toEqual(['oats'])
    expect(loaded.byTask.evening).toBeUndefined()
    const planned = saveLoaded(maple, lines, feedings, ['morning', 'evening'], loaded)
    expect(planned).toEqual({ lines: [], feedings: [] })
    expect(todayBoard(maple, tasks, lines, feedings, meals)).toEqual(before)

    const shared = animal({ id: 'maple', name: 'Maple', feedByTime: false, feed: '', supplements: '' })
    const sharedMeals = [meal({ id: 'beet', horseId: 'maple', taskId: 'morning', name: 'Beet pulp' })]
    const sharedBefore = todayBoard(shared, tasks, [], [], sharedMeals)
    const sharedLoaded = editorFeedSelection({ animal: shared, lines: [], feedings: [], taskIds: ['morning', 'evening'] })
    expect(saveLoaded(shared, [], [], ['morning', 'evening'], sharedLoaded)).toEqual({ lines: [], feedings: [] })
    expect(todayBoard(shared, tasks, [], [], sharedMeals)).toEqual(sharedBefore)
  })
})

function todayBoard(
  horse: Horse,
  tasks: Task[],
  lines: FeedLine[],
  feedings: AnimalFeeding[],
  meals: MealItem[],
): Record<string, string[]> {
  const board: Record<string, string[]> = {}
  for (const task of feedingChoresForAnimal(tasks, horse.id)) {
    board[task.id] = itemsForFeeding({ animal: horse, taskId: task.id, lines, feedings, meals }).map((item) => feedItemLabel(item))
  }
  return board
}

function saveLoaded(
  horse: Horse,
  lines: FeedLine[],
  feedings: AnimalFeeding[],
  taskIds: string[],
  loaded: ReturnType<typeof editorFeedSelection>,
) {
  return feedPlanWrites({
    animal: horse,
    lines,
    feedings,
    taskIds,
    deviceId: 'phone',
    now,
    drafts: loaded.drafts,
    feedByTime: Boolean(horse.feedByTime),
    allPicks: loaded.allPicks,
    byTask: loaded.byTask,
    skippedTaskIds: loaded.skippedTaskIds,
  })
}

function feedingTask(id: string, title: string, time: string): Task {
  return {
    ...chore(id, []),
    title,
    time,
  }
}

function chore(id: string, horseIds: string[]): Task {
  return {
    id,
    title: id === 'morning' ? 'Morning feed' : 'Cow mash',
    kind: 'feeding',
    horseIds,
    time: '07:00',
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
