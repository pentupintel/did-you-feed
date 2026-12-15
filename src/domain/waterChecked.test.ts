import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { doneLine } from '../data/db'
import type { Completion } from './types'
import { asksWaterChecked, feedingDoneText, isFeedingCheckoff } from './waterChecked'

function completion(extra: Partial<Completion> = {}): Completion {
  return {
    id: 'done-1',
    taskId: 'task-1',
    date: '2026-12-06',
    horseIds: [],
    titleSnapshot: 'Morning feed',
    kindSnapshot: 'feeding',
    horseNamesSnapshot: ['Whole barn'],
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
    createdAt: '2026-12-06T11:40:00.000Z',
    updatedAt: '2026-12-06T11:40:00.000Z',
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...extra,
  }
}

describe('water checked', () => {
  it('asks at feedings unless the owner turned it off', () => {
    expect(asksWaterChecked(undefined)).toBe(true)
    expect(asksWaterChecked(null)).toBe(true)
    expect(asksWaterChecked(true)).toBe(true)
    expect(asksWaterChecked(false)).toBe(false)
    expect(isFeedingCheckoff('feeding')).toBe(true)
    expect(isFeedingCheckoff('other')).toBe(false)
    expect(isFeedingCheckoff('care')).toBe(false)
  })

  it('writes the history line only when the box was checked', () => {
    expect(
      feedingDoneText({ title: 'Morning feed', who: 'Janet', when: '6:40 AM', waterChecked: true }),
    ).toBe('Morning feed · Janet · 6:40 AM · water checked')
    expect(feedingDoneText({ title: 'Evening feed', who: 'John', when: '5:10 PM', waterChecked: false })).toBeNull()
    const checked = doneLine(completion({ waterChecked: true }))
    expect(checked.startsWith('Morning feed · Janet · ')).toBe(true)
    expect(checked.endsWith(' · water checked')).toBe(true)
    const plain = doneLine(completion({ waterChecked: false }))
    expect(plain.startsWith('Fed by Janet at ')).toBe(true)
    expect(plain).not.toContain('water checked')
    expect(doneLine(completion({ kindSnapshot: 'other', waterChecked: true, titleSnapshot: 'Blankets' }))).not.toContain(
      'water checked',
    )
  })

  it('stores the column and the owner switch without touching older migrations', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261206130100_water_checked.sql', import.meta.url), 'utf8')
    expect(sql).toContain('alter table public.completions')
    expect(sql).toContain('add column if not exists water_checked boolean default false')
    expect(sql).toContain('alter table public.barns')
    expect(sql).toContain('add column if not exists ask_water_checked boolean default true')
    expect(sql).not.toContain('create policy')
    expect(sql).not.toContain('row level security')
    const names = readFileSync(new URL('../../supabase/migrations/20261205180000_water_troughs.sql', import.meta.url), 'utf8')
    expect(names).not.toContain('water_checked')
    const sheet = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    const done = sheet.slice(sheet.indexOf('export function DoneSheet'), sheet.indexOf('export function UpcomingSheet'))
    expect(done).toContain('Water checked')
    expect(done).toContain('asksWaterChecked')
    expect(done).toContain("item.task.kind === 'feeding'")
    expect(done).toContain('const [waterChecked, setWaterChecked] = useState(false)')
    expect(done).toContain('Stalls cleaned')
    const today = readFileSync(new URL('../screens/Today.tsx', import.meta.url), 'utf8')
    const calendar = readFileSync(new URL('../screens/CalendarScreen.tsx', import.meta.url), 'utf8')
    const profile = readFileSync(new URL('../screens/BarnSetup.tsx', import.meta.url), 'utf8')
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    expect(today).toContain('feedingDoneText')
    expect(calendar).toContain('feedingDoneText')
    expect(profile).toContain("Ask 'Water checked' at feedings")
    expect(profile).toContain('canEdit')
    expect(remote).toContain('ask_water_checked')
    expect(remote).toContain('water_checked')
    expect(remote).toContain('canEditAnimalCare')
  })
})
