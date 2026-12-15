import { describe, expect, it } from 'vitest'
import type { TaskKind } from '../domain/types'
import { rowsToImport } from './syncPlan'
import {
  feedingIdsToRestore,
  planDuplicateCleanup,
  shouldApplyRemoteDelete,
  shouldSeedDefaultTasks,
  type ChipIdentity,
  type CompletionPointer,
  type TaskIdentity,
} from './taskDedupe'

function task(partial: Partial<TaskIdentity> & Pick<TaskIdentity, 'id' | 'title' | 'time'>): TaskIdentity {
  return {
    kind: 'feeding' as TaskKind,
    repeat: { type: 'daily' },
    horseIds: [],
    createdAt: partial.id,
    deletedAt: null,
    ...partial,
  }
}

function done(id: string, taskId: string): CompletionPointer {
  return { id, taskId, deletedAt: null }
}

describe('duplicate tasks after a restore', () => {
  it('imports a second Morning feed when only the id is new', () => {
    const local = ['phone-morning']
    const server = [
      { id: 'phone-morning', title: 'Morning feed' },
      { id: 'server-morning', title: 'Morning feed' },
    ]
    expect(rowsToImport(local, server)).toEqual([{ id: 'server-morning', title: 'Morning feed' }])
  })

  it('keeps the server row and re-points completions off the extra copy', () => {
    const plan = planDuplicateCleanup({
      tasks: [
        task({ id: 'phone-morning', title: 'Morning feed', time: '09:00', createdAt: '2026-01-01T00:00:00.000Z' }),
        task({ id: 'server-morning', title: 'Morning feed', time: '9:00', createdAt: '2026-02-01T00:00:00.000Z' }),
      ],
      completions: [done('done-1', 'phone-morning')],
      chips: [],
      serverTaskIds: ['server-morning'],
    })
    expect(plan.retireTaskIds).toEqual(['phone-morning'])
    expect(plan.taskRedirect).toEqual({ 'phone-morning': 'server-morning' })
    expect(plan.completionUpdates).toEqual([{ id: 'done-1', taskId: 'server-morning' }])
  })

  it('keeps the oldest server id when both copies are already on the server', () => {
    const plan = planDuplicateCleanup({
      tasks: [
        task({ id: 'newer', title: 'Morning feed', time: '09:00', createdAt: '2026-03-01T00:00:00.000Z' }),
        task({ id: 'older', title: 'Morning feed', time: '09:00', createdAt: '2026-01-01T00:00:00.000Z' }),
      ],
      completions: [],
      chips: [],
      serverTaskIds: ['newer', 'older'],
    })
    expect(plan.retireTaskIds).toEqual(['newer'])
    expect(plan.taskRedirect.newer).toBe('older')
  })

  it('removes the extra 8:00 PM Evening feed and keeps 7:00 PM', () => {
    const plan = planDuplicateCleanup({
      tasks: [
        task({ id: 'seven', title: 'Evening feed', time: '19:00', createdAt: '2026-01-01T00:00:00.000Z' }),
        task({ id: 'eight', title: 'Evening feed', time: '20:00', createdAt: '2026-01-02T00:00:00.000Z' }),
      ],
      completions: [],
      chips: [],
      serverTaskIds: ['seven', 'eight'],
    })
    expect(plan.retireTaskIds).toEqual(['eight'])
    expect(plan.taskRedirect.eight).toBe('seven')
  })

  it('does not merge the same title when the assignment differs', () => {
    const plan = planDuplicateCleanup({
      tasks: [
        task({ id: 'barn', title: 'Morning feed', time: '09:00', horseIds: [], createdAt: '1' }),
        task({ id: 'one', title: 'Morning feed', time: '09:00', horseIds: ['maple'], createdAt: '2' }),
      ],
      completions: [],
      chips: [],
    })
    expect(plan.retireTaskIds).toEqual([])
  })

  it('does not merge a daily chore with a one-time chore', () => {
    const plan = planDuplicateCleanup({
      tasks: [
        task({ id: 'daily', title: 'Morning feed', time: '09:00', createdAt: '1' }),
        task({ id: 'once', title: 'Morning feed', time: '09:00', repeat: { type: 'once' }, createdAt: '2' }),
      ],
      completions: [],
      chips: [],
    })
    expect(plan.retireTaskIds).toEqual([])
  })

  it('ignores a copy that is already hidden', () => {
    const plan = planDuplicateCleanup({
      tasks: [
        task({ id: 'live', title: 'Morning feed', time: '09:00', createdAt: '1' }),
        task({ id: 'gone', title: 'Morning feed', time: '09:00', createdAt: '2', deletedAt: '2026-04-01T00:00:00.000Z' }),
      ],
      completions: [],
      chips: [],
    })
    expect(plan.retireTaskIds).toEqual([])
  })
})

describe('default rows are not created twice', () => {
  it('does not seed feeding tasks when the barn already has one', () => {
    expect(shouldSeedDefaultTasks([])).toBe(true)
    expect(shouldSeedDefaultTasks([{ deletedAt: '2026-01-01T00:00:00.000Z' }])).toBe(true)
    expect(shouldSeedDefaultTasks([{ deletedAt: null }])).toBe(false)
  })

  it('collapses seeded note chips that share a label, and leaves a custom chip', () => {
    const chips: ChipIdentity[] = [
      { id: 'limp-a', label: 'Limping', scope: 'horse', createdAt: '2026-02-01T00:00:00.000Z', deletedAt: null },
      { id: 'limp-b', label: 'Limping', scope: 'horse', createdAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
      { id: 'note-a', label: 'Gate latch', scope: 'barn', createdAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
      { id: 'note-b', label: 'Gate latch', scope: 'barn', createdAt: '2026-03-01T00:00:00.000Z', deletedAt: null },
    ]
    const plan = planDuplicateCleanup({
      tasks: [],
      completions: [],
      chips,
      serverChipIds: ['limp-b'],
    })
    expect(plan.retireChipIds).toEqual(['limp-a'])
  })
})

describe('whole-barn morning feeds that Today shows twice', () => {
  it('collapses copies that differ only by end date, span, or how whole barn is stored', () => {
    const plan = planDuplicateCleanup({
      tasks: [
        task({ id: 'open', title: 'Morning feed', time: '09:00', createdAt: '2026-01-01T00:00:00.000Z', endDate: null, spanDays: null, horseIds: [] }),
        task({ id: 'ended', title: 'Morning feed', time: '9:00', createdAt: '2026-02-01T00:00:00.000Z', endDate: '2026-12-31', spanDays: 14, horseIds: null }),
        task({ id: 'star', title: 'Morning feed', time: '09:00:00', createdAt: '2026-03-01T00:00:00.000Z', horseIds: ['*'] }),
      ],
      completions: [],
      chips: [],
      today: '2026-12-02',
    })
    expect(plan.retireTaskIds.sort()).toEqual(['ended', 'star'])
    expect(plan.taskRedirect.ended).toBe('open')
    expect(plan.taskRedirect.star).toBe('open')
  })

  it('hides the 8:00 PM Evening feed and keeps the 7:00 PM one', () => {
    const plan = planDuplicateCleanup({
      tasks: [
        task({ id: 'seven', title: 'Evening feed', time: '19:00', createdAt: '2026-01-01T00:00:00.000Z' }),
        task({ id: 'seven-words', title: 'Evening feed', time: '7:00 PM', createdAt: '2026-01-03T00:00:00.000Z' }),
        task({ id: 'eight', title: 'Evening feed', time: '20:00', createdAt: '2026-01-02T00:00:00.000Z' }),
        task({ id: 'lunch', title: 'Lunch feed', time: '20:00', createdAt: '2026-01-02T00:00:00.000Z' }),
      ],
      completions: [done('fed', 'eight')],
      chips: [],
    })
    expect(plan.retireTaskIds).toContain('eight')
    expect(plan.retireTaskIds).toContain('seven-words')
    expect(plan.taskRedirect.eight).toBe('seven')
    expect(plan.taskRedirect['seven-words']).toBe('seven')
    expect(plan.retireTaskIds).not.toContain('lunch')
    expect(plan.completionUpdates).toEqual([{ id: 'fed', taskId: 'seven' }])
  })

  it('leaves a removed feeding removed', () => {
    const tasks = [
      task({
        id: 'seven',
        title: 'Evening feed',
        time: '19:00',
        createdAt: '2026-01-01T00:00:00.000Z',
        deletedAt: '2026-12-02T18:00:00.000Z',
        startDate: '2026-01-01',
      }),
      task({ id: 'eight', title: 'Evening feed', time: '20:00', createdAt: '2026-01-02T00:00:00.000Z', startDate: '2026-01-01' }),
    ]
    expect(feedingIdsToRestore(tasks, '2026-12-02')).toEqual([])
  })

  it('does not bring back a duplicate that still has a live copy', () => {
    const tasks = [
      task({ id: 'live', title: 'Morning feed', time: '09:00', createdAt: '2026-01-01T00:00:00.000Z', startDate: '2026-01-01' }),
      task({
        id: 'extra',
        title: 'Morning feed',
        time: '09:00',
        createdAt: '2026-02-01T00:00:00.000Z',
        deletedAt: '2026-12-02T18:00:00.000Z',
        startDate: '2026-01-01',
      }),
    ]
    expect(feedingIdsToRestore(tasks, '2026-12-02')).toEqual([])
  })
})

describe('duplicate animals and people', () => {
  it('keeps the server copy of the same name and type', () => {
    const plan = planDuplicateCleanup({
      tasks: [],
      completions: [],
      chips: [],
      horses: [
        { id: 'server-squirrel', name: 'Squirrel', type: 'horse', createdAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
        { id: 'local-squirrel', name: ' squirrel ', type: 'horse', createdAt: '2026-06-01T00:00:00.000Z', deletedAt: null },
        { id: 'jasmin-a', name: 'Jasmin', type: 'dog', createdAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
        { id: 'jasmin-b', name: 'Jasmin', type: 'dog', createdAt: '2026-02-01T00:00:00.000Z', deletedAt: null },
      ],
      people: [
        { id: 'server-caroline', name: 'Caroline', createdAt: '2026-01-01T00:00:00.000Z', deletedAt: null },
        { id: 'local-caroline', name: 'caroline', createdAt: '2026-03-01T00:00:00.000Z', deletedAt: null },
      ],
      serverAnimalIds: ['server-squirrel', 'jasmin-a'],
      serverPeopleIds: ['server-caroline'],
    })
    expect(plan.retireAnimalIds).toEqual(['local-squirrel', 'jasmin-b'])
    expect(plan.animalRedirect['local-squirrel']).toBe('server-squirrel')
    expect(plan.animalRedirect['jasmin-b']).toBe('jasmin-a')
    expect(plan.retirePersonIds).toEqual(['local-caroline'])
    expect(plan.personRedirect['local-caroline']).toBe('server-caroline')
  })
})

describe('a remote soft-delete reaches the phone', () => {
  it('hides the local row when the server copy was hidden later', () => {
    expect(
      shouldApplyRemoteDelete(
        { deletedAt: null, updatedAt: '2026-01-01T00:00:00.000Z' },
        { deletedAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' },
      ),
    ).toBe(true)
  })

  it('keeps a newer edit on the phone', () => {
    expect(
      shouldApplyRemoteDelete(
        { deletedAt: null, updatedAt: '2026-03-01T00:00:00.000Z' },
        { deletedAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' },
      ),
    ).toBe(false)
  })
})
