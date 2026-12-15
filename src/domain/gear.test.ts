import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { OutboxEntry } from './types'
import type { AnimalGear, Horse, MealItem } from './types'
import { gearControls, gearSummary, planGearRemove, planGearWrite } from './careCard'
import { editorFeedSelection, feedPlanWrites, mealEditsToSave } from './feedMenu'
import { carePullDecision, confirmChanges } from '../data/syncPlan'

const now = '2026-12-10T12:00:00.000Z'
const later = '2026-12-10T12:05:00.000Z'

function gear(partial: Partial<AnimalGear> = {}): AnimalGear {
  return {
    id: 'navy',
    horseId: 'copper',
    gearType: 'blanket',
    name: 'Navy',
    color: '',
    whenToUse: '',
    whereStored: '',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

describe('sheets and blankets', () => {
  it('adds a blanket, edits it, and soft-deletes it on the same row', () => {
    const added = planGearWrite({
      horseId: 'copper',
      deviceId: 'phone',
      now,
      existing: null,
      draft: { id: 'navy', gearType: 'blanket', name: 'Navy', color: 'blue', whenToUse: 'Cold nights', whereStored: 'Tack room' },
    })
    if ('error' in added) throw new Error(added.error)
    expect(added.row.id).toBe('navy')
    expect(added.row.deletedAt).toBeNull()
    expect(gearSummary(added.row)).toBe('Blanket · Navy · blue · Cold nights · Tack room')

    const edited = planGearWrite({
      horseId: 'copper',
      deviceId: 'phone',
      now: later,
      existing: added.row,
      draft: { gearType: 'sheet', name: 'Rain sheet', color: 'blue', whenToUse: 'Wet days', whereStored: 'Tack room' },
    })
    if ('error' in edited) throw new Error(edited.error)
    expect(edited.row.id).toBe('navy')
    expect(edited.row.gearType).toBe('sheet')
    expect(edited.row.name).toBe('Rain sheet')
    expect(edited.row.deletedAt).toBeNull()

    const removed = planGearRemove(edited.row, later)
    expect(removed.id).toBe('navy')
    expect(removed.deletedAt).toBe(later)
    expect(removed.name).toBe('Rain sheet')
  })

  it('uploads a gear change and keeps a newer local copy through a pull', async () => {
    const removed = planGearRemove(gear({ name: 'Navy', updatedAt: later }), later)
    const server = new Map<string, AnimalGear>()
    const queued: OutboxEntry = {
      id: 'gear-edit',
      entity: 'animalGear',
      entityId: removed.id,
      op: 'delete',
      payload: removed,
      createdAt: later,
    }
    const offline = await confirmChanges([queued], async () => {
      throw new Error('offline')
    })
    expect(offline.confirmed).toEqual([])
    expect(offline.failed).toBe(true)
    const sent = await confirmChanges([queued], async (entry) => {
      server.set(entry.entityId, entry.payload as AnimalGear)
    })
    expect(sent.confirmed).toEqual(['gear-edit'])
    expect(server.get('navy')?.deletedAt).toBe(later)
    expect(
      carePullDecision({
        localUpdatedAt: later,
        remoteUpdatedAt: now,
        pending: true,
      }),
    ).toBe('keep')
    expect(
      carePullDecision({
        localUpdatedAt: now,
        remoteUpdatedAt: later,
        pending: false,
      }),
    ).toBe('apply')
  })

  it('shows edit controls only to someone who can change care', () => {
    expect(gearControls(true)).toEqual({ add: true, edit: true, remove: true })
    expect(gearControls(false)).toEqual({ add: false, edit: false, remove: false })
  })

  it('a no-change save still writes nothing', () => {
    const copper: Horse = {
      id: 'copper',
      name: 'Copper',
      color: 'chestnut',
      notes: '',
      archived: false,
      feed: '',
      supplements: '',
      feedByTime: true,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncStatus: 'local',
      deviceId: 'phone',
    }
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
    expect(mealEditsToSave([beet], [beet])).toEqual([])
    const loaded = editorFeedSelection({ animal: copper, lines: [], feedings: [], taskIds: ['evening'] })
    expect(
      feedPlanWrites({
        animal: copper,
        lines: [],
        feedings: [],
        taskIds: ['evening'],
        deviceId: 'phone',
        now: later,
        drafts: loaded.drafts,
        feedByTime: true,
        allPicks: loaded.allPicks,
        byTask: loaded.byTask,
        skippedTaskIds: loaded.skippedTaskIds,
      }),
    ).toEqual({ lines: [], feedings: [] })
    const horses = readFileSync(new URL('../screens/Horses.tsx', import.meta.url), 'utf8')
    const save = horses.slice(horses.indexOf('async function save'), horses.indexOf('function horseFrom'))
    expect(save).not.toContain('saveAnimalGear')
    const screen = horses.slice(horses.indexOf('<FeedMenu'), horses.indexOf('<AnimalContacts'))
    expect(screen).toContain('<GearSection')
    const card = readFileSync(new URL('../ui/CareCard.tsx', import.meta.url), 'utf8')
    expect(card).toContain('<GearSection')
    const section = readFileSync(new URL('../ui/GearSection.tsx', import.meta.url), 'utf8')
    expect(section).toContain('Add a sheet or blanket')
    expect(section).toContain('<BackButton')
    expect(section).toContain('planGearRemove')
  })
})
