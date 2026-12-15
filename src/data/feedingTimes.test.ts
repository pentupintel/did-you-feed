import { describe, expect, it } from 'vitest'
import type { Task } from '../domain/types'
import { defaultFeedTask } from './taskDedupe'
import { barnFeedings, canRemoveBarnFeeding, editedFeeding, hasSameFeedingName, isWholeBarnDailyFeeding, newBarnFeeding, removeFeedingPrompt } from './feedingTimes'

function feed(partial: Partial<Task> & Pick<Task, 'id' | 'title' | 'time'>): Task {
  return {
    ...defaultFeedTask({
      id: partial.id,
      title: partial.title,
      time: partial.time,
      startDate: '2026-12-02',
      createdAt: partial.id,
      deviceId: 'phone',
    }),
    ...partial,
  }
}

describe('feeding times', () => {
  it('lists whole-barn daily feedings and leaves a named-animal chore out', () => {
    const rows = barnFeedings([
      feed({ id: 'eve', title: 'Evening feed', time: '20:00' }),
      feed({ id: 'morn', title: 'Morning feed', time: '09:00' }),
      feed({ id: 'peanut', title: 'Morning feed', time: '09:00', horseIds: ['peanut'] }),
      feed({ id: 'gone', title: 'Night feed', time: '22:00', deletedAt: '2026-12-02T00:00:00.000Z' }),
    ])
    expect(rows.map((task) => task.id)).toEqual(['morn', 'eve'])
    expect(isWholeBarnDailyFeeding(feed({ id: 'star', title: 'Lunch', time: '12:00', horseIds: ['*'] }))).toBe(true)
  })

  it('changes the time on the same task', () => {
    const original = feed({ id: 'eve', title: 'Evening feed', time: '19:00' })
    const next = editedFeeding(original, 'Evening feed', '20:00')
    expect(next.id).toBe(original.id)
    expect(next.time).toBe('20:00')
    expect(barnFeedings([next])).toHaveLength(1)
  })

  it('adds one daily whole-barn feeding', () => {
    const created = newBarnFeeding({
      id: 'lunch',
      title: ' Lunch feed ',
      time: '12:30',
      startDate: '2026-12-02',
      createdAt: '2026-12-02T00:00:00.000Z',
      deviceId: 'phone',
    })
    expect(created.id).toBe('lunch')
    expect(created.title).toBe('Lunch feed')
    expect(created.horseIds).toEqual([])
    expect(created.repeat).toEqual({ type: 'daily' })
    expect(created.kind).toBe('feeding')
  })

  it('lets the last feeding be removed too', () => {
    expect(canRemoveBarnFeeding(2)).toEqual({ ok: true })
    expect(canRemoveBarnFeeding(1)).toEqual({ ok: true })
    expect(removeFeedingPrompt('Evening feed', '8:00 PM')).toBe(
      'Remove Evening feed at 8:00 PM? This removes that feeding from the daily list.',
    )
    const rows = [
      feed({ id: 'morn', title: 'Morning feed', time: '09:00' }),
      feed({ id: 'eve', title: 'Evening feed', time: '19:00' }),
    ]
    expect(hasSameFeedingName(rows, 'Evening feed')).toBe(true)
    expect(hasSameFeedingName(rows, 'Lunch feed')).toBe(false)
  })
})
