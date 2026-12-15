import type {
  BarnEvent,
  Completion,
  Horse,
  NoteChip,
  Person,
  Settings,
  Snapshot,
  Task,
} from './types'
import { DEFAULT_CHIPS } from './types'
import { addDays, diffDays, localDate } from './dates'

function iso(d: Date): string {
  return d.toISOString()
}

function atHour(day: string, hhmm: string): string {
  const [y, m, d] = day.split('-').map(Number)
  const [hh, mm] = hhmm.split(':').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1, hh ?? 8, mm ?? 0, 0, 0).toISOString()
}

/** A made-up barn. No real people, no real horses. */
export function buildDemo(now: Date, deviceId: string): Snapshot {
  const today = localDate(now)
  const created = iso(now)

  const settings: Settings = {
    id: 'app',
    onboarded: true,
    barnName: 'Meadowlight Farm',
    ownerName: 'Alex Morgan',
    ownerPersonId: 'demo-alex',
    schemaVersion: 1,
    deviceId,
    createdAt: created,
    updatedAt: created,
  }

  const base = {
    createdAt: created,
    updatedAt: created,
    deletedAt: null,
    syncStatus: 'local' as const,
    deviceId,
  }

  const people: Person[] = [
    { ...base, id: 'demo-alex', name: 'Alex Morgan', role: 'owner' },
    { ...base, id: 'demo-jordan', name: 'Jordan Blake', role: 'helper' },
    { ...base, id: 'demo-sam', name: 'Sam Ortiz', role: 'helper' },
  ]

  const horses: Horse[] = [
    {
      ...base,
      id: 'demo-maple',
      name: 'Maple',
      type: 'horse',
      color: 'chestnut',
      notes: 'Chestnut mare. Easy keeper. Likes her grain soaked.',
      feed: 'Soaked grain and a flake of hay',
      supplements: '',
      sitterNotes: 'Soak her grain. She rushes if the bucket is dry.',
      archived: false,
    },
    {
      ...base,
      id: 'demo-cinder',
      name: 'Cinder',
      color: 'black',
      notes: 'Dark gelding. Blankets when it freezes.',
      archived: false,
    },
    {
      ...base,
      id: 'demo-biscuit',
      name: 'Biscuit',
      color: 'palomino',
      notes: 'Palomino gelding. Picky with new grain.',
      archived: false,
    },
    {
      ...base,
      id: 'demo-willow',
      name: 'Willow',
      type: 'horse',
      color: 'gray',
      notes: 'Gray senior mare. Slow eater.',
      feed: 'Senior mash and soaked hay',
      supplements: '',
      sitterNotes: 'Let her finish. She eats slowly.',
      archived: false,
    },
    {
      ...base,
      id: 'demo-henny',
      name: 'Henny',
      type: 'chicken',
      color: 'palomino',
      notes: 'The laying flock. Six hens, one coop.',
      feed: 'Layer pellets, and scratch after chores',
      supplements: 'Oyster shell in a side dish',
      sitterNotes: 'Close the coop door at dusk. Count six hens.',
      archived: false,
    },
    {
      ...base,
      id: 'demo-clover',
      name: 'Clover',
      type: 'goat',
      color: 'buckskin',
      notes: 'Pygmy goat. Lives in the small pen by the hydrant.',
      feed: 'A scoop of goat chow and a flake of hay',
      supplements: '',
      sitterNotes: 'Check the pen latch. She opens a loose chain.',
      archived: false,
    },
  ]

  const task = (
    id: string,
    partial: Omit<Task, keyof typeof base | 'id'>,
  ): Task => ({ ...base, id, ...partial })

  const medStart = addDays(today, -2)

  const tasks: Task[] = [
    task('demo-am', {
      title: 'Morning feed',
      kind: 'feeding',
      horseIds: [],
      time: '07:00',
      startDate: addDays(today, -10),
      repeat: { type: 'daily' },
      pinToTodayOn: null,
      showOnCalendar: false,
      alerts: true,
      medDays: null,
      dose: null,
      notes: '',
    }),
    task('demo-pm', {
      title: 'Evening feed',
      kind: 'feeding',
      horseIds: [],
      time: '17:30',
      startDate: addDays(today, -10),
      repeat: { type: 'daily' },
      pinToTodayOn: null,
      showOnCalendar: false,
      alerts: true,
      medDays: null,
      dose: null,
      notes: '',
    }),
    task('demo-hens', {
      title: 'Feed the chickens',
      kind: 'feeding',
      horseIds: ['demo-henny'],
      time: '08:00',
      startDate: addDays(today, -10),
      repeat: { type: 'daily' },
      pinToTodayOn: null,
      showOnCalendar: false,
      alerts: true,
      medDays: null,
      dose: null,
      notes: 'Layer pellets in the coop.',
    }),
    task('demo-goat', {
      title: 'Hay for Clover',
      kind: 'feeding',
      horseIds: ['demo-clover'],
      time: '08:30',
      startDate: addDays(today, -10),
      repeat: { type: 'daily' },
      pinToTodayOn: null,
      showOnCalendar: false,
      alerts: true,
      medDays: null,
      dose: null,
      notes: 'Goat chow and a flake of hay.',
    }),
    task('demo-turnout', {
      title: 'Turnout',
      kind: 'care',
      horseIds: [],
      time: '09:00',
      startDate: addDays(today, -10),
      repeat: { type: 'daily' },
      pinToTodayOn: null,
      showOnCalendar: false,
      alerts: true,
      medDays: null,
      dose: null,
      notes: 'North paddock if the gate is shut.',
    }),
    task('demo-blankets', {
      title: 'Blankets on Cinder',
      kind: 'care',
      horseIds: ['demo-cinder'],
      time: '16:00',
      startDate: addDays(today, -10),
      repeat: { type: 'daily' },
      pinToTodayOn: null,
      showOnCalendar: false,
      alerts: true,
      medDays: null,
      dose: null,
      notes: '',
    }),
    task('demo-fly', {
      title: 'Fly spray',
      kind: 'extra',
      horseIds: [],
      time: '12:00',
      startDate: addDays(today, -10),
      repeat: { type: 'daily' },
      pinToTodayOn: null,
      showOnCalendar: false,
      alerts: true,
      medDays: null,
      dose: null,
      notes: 'An extra. It reminds you if it sits open.',
    }),
    task('demo-bute', {
      title: 'Bute for Maple',
      kind: 'med',
      horseIds: ['demo-maple'],
      time: '07:30',
      startDate: medStart,
      repeat: { type: 'daily' },
      pinToTodayOn: null,
      showOnCalendar: false,
      alerts: true,
      medDays: 7,
      dose: '1 scoop in the feed',
      notes: 'With the vet until the course ends.',
    }),
    task('demo-fence', {
      title: 'Fence walk',
      kind: 'other',
      horseIds: [],
      time: '11:00',
      startDate: addDays(today, 6),
      repeat: { type: 'once' },
      pinToTodayOn: null,
      showOnCalendar: true,
      alerts: true,
      medDays: null,
      dose: null,
      notes: 'Check the north line after the rain.',
    }),
    task('demo-soak', {
      title: "Soak Willow's hay",
      kind: 'care',
      horseIds: ['demo-willow'],
      time: '15:00',
      startDate: addDays(today, 3),
      repeat: { type: 'once' },
      pinToTodayOn: today,
      showOnCalendar: true,
      alerts: true,
      medDays: null,
      dose: null,
      notes: 'Pinned onto Today with “Add to Today list now”.',
    }),
  ]

  const event = (
    id: string,
    partial: Omit<BarnEvent, keyof typeof base | 'id'>,
  ): BarnEvent => ({ ...base, id, ...partial })

  const events: BarnEvent[] = [
    event('demo-farrier', {
      title: 'Farrier — trim all four',
      type: 'farrier',
      date: addDays(today, 4),
      time: '10:00',
      horseIds: [],
      notes: 'Riley Quinn, the sample farrier. Not a real appointment.',
      attended: false,
    }),
    event('demo-vet', {
      title: 'Vet recheck for Maple',
      type: 'vet',
      date: addDays(today, 12),
      time: '14:00',
      horseIds: ['demo-maple'],
      notes: 'Sample visit. Dr. Ellis is made up.',
      attended: false,
    }),
  ]

  const chips: NoteChip[] = DEFAULT_CHIPS.map((chip, sort) => ({
    ...base,
    id: `demo-chip-${sort}`,
    label: chip.label,
    scope: chip.scope,
    sort,
  }))

  const completions: Completion[] = []

  const done = (
    taskId: string,
    date: string,
    hhmm: string,
    extra: Partial<Completion> = {},
  ) => {
    const t = tasks.find((x) => x.id === taskId)
    if (!t) return
    const names =
      t.horseIds.length === 0
        ? ['All horses']
        : t.horseIds.map((id) => horses.find((h) => h.id === id)?.name ?? 'Horse')
    const med =
      t.kind === 'med' && t.medDays
        ? { medDay: diffDays(date, t.startDate) + 1, medTotal: t.medDays }
        : { medDay: null, medTotal: null }
    completions.push({
      ...base,
      id: `demo-done-${taskId}-${date}`,
      createdAt: atHour(date, hhmm),
      updatedAt: atHour(date, hhmm),
      taskId,
      date,
      horseIds: t.horseIds,
      titleSnapshot: t.title,
      kindSnapshot: t.kind,
      horseNamesSnapshot: names,
      waterFilled: t.kind === 'feeding',
      stallsCleaned: t.kind === 'feeding',
      chips: t.kind === 'feeding' ? ['Low on feed'] : [],
      note: '',
      doseLogged: t.kind === 'med',
      doseSnapshot: t.dose,
      medDay: med.medDay,
      medTotal: med.medTotal,
      personId: 'demo-alex',
      personNameSnapshot: 'Alex Morgan',
      ...extra,
    })
  }

  for (let offset = -10; offset <= -1; offset++) {
    const date = addDays(today, offset)
    done('demo-am', date, '07:10')
    done('demo-hens', date, '08:05')
    done('demo-goat', date, '08:35')
    done('demo-turnout', date, '09:05')
    done('demo-blankets', date, '16:05')
    if (offset !== -1) {
      done('demo-fly', date, '12:10', {
        waterFilled: false,
        stallsCleaned: false,
        chips: [],
      })
      done('demo-pm', date, '17:40')
    }
    if (date >= medStart && date < today) done('demo-bute', date, '07:35')
  }

  return { settings, horses, people, tasks, events, completions, chips }
}
