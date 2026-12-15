import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { animalSkipsFeeding, animalsOnFeeding } from './animalFeeding'
import {
  canRemoveAnimalFeeding,
  feedingCadenceLabel,
  feedRowSkipped,
  formatFeedPicks,
  itemsForFeeding,
  parseFeedPicks,
  planFeedingPickRows,
  skippedFeedingIds,
} from './feedMenu'
import { openHorseIds } from './schedule'
import type { AnimalFeeding, Completion, Horse, Task } from './types'

const now = '2026-12-06T12:00:00.000Z'

function horse(partial: Partial<Horse> & Pick<Horse, 'id' | 'name'>): Horse {
  return {
    color: 'chestnut',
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

function task(id: string): Task {
  return {
    id,
    title: id === 'morning' ? 'Morning feed' : 'Evening feed',
    kind: 'feeding',
    horseIds: [],
    time: id === 'morning' ? '07:00' : '17:00',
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

function row(partial: Partial<AnimalFeeding>): AnimalFeeding {
  return {
    id: 'row',
    horseId: 'charlie',
    taskId: 'evening',
    grain: '',
    hay: '',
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

describe('an animal can skip one barn feeding', () => {
  it('stores the skip in the existing feeding JSON and keeps one feeding', () => {
    expect(feedingCadenceLabel(['Morning feed'])).toBe('Morning only')
    expect(feedingCadenceLabel(['Morning feed', 'Evening feed'])).toBeNull()
    expect(canRemoveAnimalFeeding(2)).toBe(true)
    expect(canRemoveAnimalFeeding(1)).toBe(false)
    expect(skippedFeedingIds(['morning', 'evening'], ['morning', 'evening'])).toEqual(['evening'])
    const grain = formatFeedPicks([{ lineId: 'senior', amount: '2 qt' }], true)
    expect(feedRowSkipped(grain)).toBe(true)
    expect(parseFeedPicks(grain)).toEqual([{ lineId: 'senior', amount: '2 qt' }])
    const saved = planFeedingPickRows({
      horseId: 'charlie',
      deviceId: 'phone',
      now,
      existing: [],
      taskIds: ['morning', 'evening'],
      feedByTime: true,
      allPicks: null,
      byTask: { morning: [{ lineId: 'senior', amount: '' }] },
      skippedTaskIds: ['evening'],
    })
    expect(saved.map((item) => item.taskId)).toEqual(['morning', 'evening'])
    expect(feedRowSkipped(saved.find((item) => item.taskId === 'evening')?.grain ?? '')).toBe(true)
    expect(feedRowSkipped(saved.find((item) => item.taskId === 'morning')?.grain ?? '')).toBe(false)
    const menu = readFileSync(new URL('../ui/FeedMenu.tsx', import.meta.url), 'utf8')
    expect(menu).toContain('Remove this feeding')
    expect(menu).toContain('Add a feeding')
    expect(menu).toContain('<Sheet')
  })

  it('drops that animal from the time, and leaves everyone else due', () => {
    const charlie = horse({ id: 'charlie', name: 'Charlie', feedByTime: true })
    const maple = horse({ id: 'maple', name: 'Maple' })
    const skip = row({ grain: formatFeedPicks([], true) })
    const horses = [charlie, maple]
    const evening = task('evening')
    const morning = task('morning')
    expect(animalSkipsFeeding(charlie, 'evening', [skip])).toBe(true)
    expect(animalSkipsFeeding(charlie, 'morning', [skip])).toBe(false)
    expect(animalSkipsFeeding(maple, 'evening', [skip])).toBe(false)
    expect(animalsOnFeeding(evening, horses, [skip]).map((animal) => animal.id)).toEqual(['maple'])
    expect(animalsOnFeeding(morning, horses, [skip]).map((animal) => animal.id)).toEqual(['charlie', 'maple'])
    expect(itemsForFeeding({ animal: charlie, taskId: 'evening', lines: [], feedings: [skip] })).toEqual([])
    const open = openHorseIds(evening, horses, [], '2026-12-06', [skip])
    expect(open).toEqual(['maple'])
    const done: Completion = {
      ...row({ id: 'done', horseId: 'maple', taskId: 'evening' }),
      date: '2026-12-06',
      horseIds: ['maple'],
      titleSnapshot: 'Evening feed',
      kindSnapshot: 'feeding',
      horseNamesSnapshot: ['Maple'],
      waterFilled: false,
      stallsCleaned: false,
      chips: [],
      note: '',
      doseLogged: false,
      doseSnapshot: null,
      medDay: null,
      medTotal: null,
      personId: null,
      personNameSnapshot: null,
      chipHorses: [],
      photoDataUrl: null,
    }
    expect(openHorseIds(evening, horses, [done], '2026-12-06', [skip])).toEqual([])
    expect(openHorseIds(morning, horses, [done], '2026-12-06', [skip])).toEqual(['charlie', 'maple'])
    const edge = readFileSync(new URL('../../supabase/functions/dispatch-alerts/index.ts', import.meta.url), 'utf8')
    expect(edge).toContain("from('animal_feedings')")
    expect(edge).toContain('feed_by_time')
    expect(edge).toContain('feedings: barnFeedings')
  })
})
