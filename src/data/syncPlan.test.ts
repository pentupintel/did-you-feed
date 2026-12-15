import { describe, expect, it, vi } from 'vitest'
import type { OutboxEntry } from '../domain/types'
import { barnChanges, carePullDecision, confirmChanges, isPermissionDenied, OUTBOX_RETRY_CAP, resetOutboxRetries, rowsToImport, shouldUploadWholeBarn } from './syncPlan'
import { editorFeedSelection, feedPlanWrites, mealEditsToSave } from '../domain/feedMenu'
import type { Horse, MealItem } from '../domain/types'

function change(partial: Partial<OutboxEntry> & Pick<OutboxEntry, 'id' | 'entityId'>): OutboxEntry {
  return {
    entity: 'horses',
    op: 'upsert',
    payload: { id: partial.entityId, name: 'Peanut' },
    createdAt: partial.id,
    ...partial,
  }
}

describe('fresh phone sign-in restores server data', () => {
  it('imports every server horse the phone does not have', () => {
    const server = [
      { id: 'h1', name: 'Maple' },
      { id: 'h2', name: 'Cinder' },
    ]
    expect(rowsToImport([], server)).toEqual(server)
  })
})

describe('second phone sees the first phone changes', () => {
  it('keeps a pushed horse for the other phone to import', async () => {
    const server = new Map<string, { id: string; name: string }>()
    const first: OutboxEntry[] = [change({ id: '1', entityId: 'h1', payload: { id: 'h1', name: 'Peanut' }, createdAt: '1' })]
    const sent = await confirmChanges(first, async (entry) => {
      const row = entry.payload as { id: string; name: string }
      server.set(row.id, row)
    })
    expect(sent.failed).toBe(false)
    const second = rowsToImport(new Set<string>(), [...server.values()])
    expect(second).toEqual([{ id: 'h1', name: 'Peanut' }])
  })
})

describe('offline change is queued and synced later', () => {
  it('leaves the outbox entry until the server accepts it', async () => {
    const entry = change({ id: 'offline-1', entityId: 'h1', createdAt: '1' })
    const offline = await confirmChanges([entry], async () => {
      throw new Error('offline')
    })
    expect(offline.failed).toBe(true)
    expect(offline.confirmed).toEqual([])

    const server = new Map<string, unknown>()
    const later = await confirmChanges([entry], async (item) => {
      server.set(item.entityId, item.payload)
    })
    expect(later.failed).toBe(false)
    expect(later.confirmed).toEqual(['offline-1'])
    expect(server.get('h1')).toMatchObject({ name: 'Peanut' })
  })
})

describe('a refused write does not keep posting', () => {
  it('skips a permission error and still sends the next change', async () => {
    const denied = Object.assign(new Error('new row violates row-level security policy'), { status: 403 })
    const push = vi.fn(async (entry: { entityId: string }) => {
      if (entry.entityId === 'chip-1') throw denied
    })
    const first = await confirmChanges(
      [
        change({ id: 'c', entity: 'chips', entityId: 'chip-1', createdAt: '1' }),
        change({ id: 'a', entity: 'tasks', entityId: 'task-1', createdAt: '2' }),
      ],
      push,
    )
    expect(isPermissionDenied(denied)).toBe(true)
    expect(first.failed).toBe(false)
    expect(first.denied).toBe(true)
    expect(first.confirmed).toEqual(['a'])
    push.mockClear()
    const again = await confirmChanges(
      [change({ id: 'c', entity: 'chips', entityId: 'chip-1', createdAt: '1' })],
      push,
    )
    expect(push).not.toHaveBeenCalled()
    expect(again.confirmed).toEqual([])
  })
})

describe('one refused save does not block the next', () => {
  it('sends water off even when a low-feed clear is refused, then drops that clear after the cap', async () => {
    resetOutboxRetries()
    const refused = Object.assign(new Error('not allowed'), { code: 'P0001', status: 400 })
    const sent: string[] = []
    const push = async (entry: OutboxEntry) => {
      sent.push(entry.entityId)
      if (entry.entity === 'lowFeedClears') throw refused
    }
    const entries = [
      change({ id: 'clear', entity: 'lowFeedClears', entityId: 'phantom', createdAt: '1' }),
      change({ id: 'water', entity: 'waterResolves', entityId: 'hose', createdAt: '2' }),
    ]
    const first = await confirmChanges(entries, push, 0)
    expect(sent).toEqual(['phantom', 'hose'])
    expect(first.confirmed).toEqual(['water'])
    expect(first.failed).toBe(true)
    let last = first
    for (let attempt = 1; attempt < OUTBOX_RETRY_CAP; attempt += 1) {
      last = await confirmChanges([entries[0]!], push, attempt * 60_000)
    }
    expect(sent.filter((id) => id === 'phantom')).toHaveLength(OUTBOX_RETRY_CAP)
    expect(last.confirmed).toContain('clear')
    expect(last.failed).toBe(false)
  })
})

describe('a meal or gear edit is uploaded and kept through a pull', () => {
  it('uploads a meal amount change and keeps it when the server still has the old amount', async () => {
    const server = new Map<string, { id: string; amount: string; updatedAt: string }>()
    server.set('beet', { id: 'beet', amount: '1', updatedAt: '2026-12-10T12:00:00.000Z' })
    const queued = change({
      id: 'meal-1',
      entity: 'mealItems',
      entityId: 'beet',
      createdAt: '2026-12-10T12:05:00.000Z',
      payload: { id: 'beet', amount: '2', updatedAt: '2026-12-10T12:05:00.000Z' },
    })
    const pull = carePullDecision({
      localUpdatedAt: '2026-12-10T12:05:00.000Z',
      remoteUpdatedAt: '2026-12-10T12:00:00.000Z',
      pending: true,
    })
    expect(pull).toBe('keep')
    const sent = await confirmChanges([queued], async (entry) => {
      const row = entry.payload as { id: string; amount: string; updatedAt: string }
      server.set(row.id, row)
    })
    expect(sent.confirmed).toEqual(['meal-1'])
    expect(server.get('beet')).toMatchObject({ amount: '2' })
    expect(
      carePullDecision({
        localUpdatedAt: '2026-12-10T12:05:00.000Z',
        remoteUpdatedAt: '2026-12-10T12:05:00.000Z',
        pending: false,
      }),
    ).toBe('keep')
    expect(
      carePullDecision({
        localUpdatedAt: '2026-12-10T12:00:00.000Z',
        remoteUpdatedAt: '2026-12-10T12:05:00.000Z',
        pending: false,
      }),
    ).toBe('apply')
  })

  it('uploads a gear edit instead of dropping it', async () => {
    const server = new Map<string, { id: string; name: string }>()
    const queued = change({
      id: 'gear-1',
      entity: 'animalGear',
      entityId: 'sheet-1',
      createdAt: '2',
      payload: { id: 'sheet-1', name: 'Red sheet' },
    })
    const offline = await confirmChanges([queued], async () => {
      throw new Error('offline')
    })
    expect(offline.confirmed).toEqual([])
    expect(offline.failed).toBe(true)
    const later = await confirmChanges([queued], async (entry) => {
      const row = entry.payload as { id: string; name: string }
      server.set(row.id, row)
    })
    expect(later.confirmed).toEqual(['gear-1'])
    expect(server.get('sheet-1')).toMatchObject({ name: 'Red sheet' })
    expect(
      carePullDecision({
        localUpdatedAt: '2026-12-10T12:05:00.000Z',
        remoteUpdatedAt: '2026-12-10T12:00:00.000Z',
        pending: true,
      }),
    ).toBe('keep')
  })

  it('still writes nothing when a meal was not edited', () => {
    const copper: Horse = {
      id: 'copper',
      name: 'Copper',
      color: 'chestnut',
      notes: '',
      archived: false,
      feed: '',
      supplements: '',
      feedByTime: true,
      createdAt: '2026-12-10T12:00:00.000Z',
      updatedAt: '2026-12-10T12:00:00.000Z',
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
      createdAt: '2026-12-10T12:00:00.000Z',
      updatedAt: '2026-12-10T12:00:00.000Z',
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
        now: '2026-12-10T12:05:00.000Z',
        drafts: loaded.drafts,
        feedByTime: true,
        allPicks: loaded.allPicks,
        byTask: loaded.byTask,
        skippedTaskIds: loaded.skippedTaskIds,
      }),
    ).toEqual({ lines: [], feedings: [] })
  })
})

describe('blank phone never wipes server rows', () => {
  it('does not upload an empty barn and does not import by deleting', () => {
    expect(shouldUploadWholeBarn({ horses: 0, people: 0, tasks: 0, events: 0, completions: 0 })).toBe(false)
    const server = [{ id: 'h1', name: 'Maple' }]
    expect(rowsToImport(['h1'], server)).toEqual([])
    expect(barnChanges([])).toEqual([])
  })

  it('sends nothing when the outbox is empty', async () => {
    const push = vi.fn()
    const result = await confirmChanges([], push)
    expect(push).not.toHaveBeenCalled()
    expect(result).toEqual({ confirmed: [], failed: false, denied: false })
  })
})
