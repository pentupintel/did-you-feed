import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { isWaterFinishedLine } from '../domain/water'
import { feedingDoneText, isFeedingCheckoff } from '../domain/waterChecked'
import { buildDemo } from '../domain/demo'
import type {
  BarnEvent,
  Completion,
  EntityName,
  Horse,
  FeedLine,
  AnimalFeeding,
  AnimalGear,
  MealItem,
  Ride,
  NoteChip,
  AlertMark,
  LocalInvite,
  Notice,
  OutboxEntry,
  BarnMember,
  Person,
  Settings,
  SitterLink,
  Snapshot,
  Task,
  TaskAssignment,
} from '../domain/types'
import { doseWasLogged } from '../domain/dose'
import { animalColor, animalsKept, DEFAULT_CHIPS, OLD_CHIP_LABELS, type AnimalType, type HorseColor } from '../domain/types'
import { outboxLostToServer, remoteCopyWins, serverStampCoversLocal } from '../domain/syncWinner'
import { carePullDecision } from './syncPlan'
import { planDuplicateCleanup, remapIds, shouldApplyRemoteDelete } from './taskDedupe'
import { planFeedingSchedule, plannedSetupFeeds, type FeedingSchedule } from './feedingTimes'
import { mergeAnimalPhoto } from './animalPhoto'
import { doneNoticeId } from '../domain/alerts'
import { preserveJoinedBarn, readMemberBarn } from '../domain/memberBarn'

let releaseJoined = false

/** The next settings save may clear a joined barn. Sign-out and removal use this. */
export function releaseJoinedBarn(): void {
  releaseJoined = true
}
import { addDays, browserTimeZone, localDate } from '../domain/dates'
import { buildToday, occursOn, openHorseIds } from '../domain/schedule'
import { formatClock } from '../domain/dates'

interface BarnDB extends DBSchema {
  horses: { key: string; value: Horse }
  people: { key: string; value: Person }
  tasks: { key: string; value: Task }
  events: { key: string; value: BarnEvent }
  completions: { key: string; value: Completion }
  chips: { key: string; value: NoteChip }
  assignments: { key: string; value: TaskAssignment }
  members: { key: string; value: BarnMember }
  settings: { key: string; value: Settings }
  outbox: { key: string; value: OutboxEntry }
  notices: { key: string; value: Notice }
  sitterLinks: { key: string; value: SitterLink }
  invites: { key: string; value: LocalInvite }
  alertMarks: { key: string; value: AlertMark }
  feedLines: { key: string; value: FeedLine }
  animalFeedings: { key: string; value: AnimalFeeding }
  rides: { key: string; value: Ride }
  animalPhotos: { key: string; value: import('../domain/animalGallery').AnimalGalleryPhoto }
  animalGear: { key: string; value: import('../domain/types').AnimalGear }
  mealItems: { key: string; value: import('../domain/types').MealItem }
  journalNotes: { key: string; value: import('../domain/types').JournalNote }
  pastures: { key: string; value: import('../domain/types').Pasture }
  projects: { key: string; value: import('../domain/types').Project }
  projectSignups: { key: string; value: import('../domain/types').ProjectSignup }
}

const STORES = [
  'horses',
  'people',
  'tasks',
  'events',
  'completions',
  'chips',
  'assignments',
  'members',
  'settings',
  'outbox',
  'notices',
  'sitterLinks',
  'invites',
  'alertMarks',
  'feedLines',
  'animalFeedings',
  'rides',
  'animalPhotos',
  'animalGear',
  'mealItems',
  'journalNotes',
  'pastures',
  'projects',
  'projectSignups',
] as const

type StoreName = (typeof STORES)[number]

let dbPromise: Promise<IDBPDatabase<BarnDB>> | null = null

function open(): Promise<IDBPDatabase<BarnDB>> {
  if (!dbPromise) {
    dbPromise = openDB<BarnDB>('did-you-feed', 10, {
      upgrade(db) {
        for (const name of STORES) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' })
        }
      },
    })
  }
  return dbPromise
}

function nowIso(): string {
  return new Date().toISOString()
}

const listeners = new Set<() => void>()

/** Fired after a durable outbox entry is stored. Sync listens; the screens do not. */
export function onLocalChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function notifyLocalChange(): void {
  for (const fn of [...listeners]) fn()
}

async function enqueue(
  entity: EntityName,
  entityId: string,
  op: OutboxEntry['op'],
  payload: unknown,
): Promise<void> {
  const db = await open()
  await db.put('outbox', {
    id: crypto.randomUUID(),
    entity,
    entityId,
    op,
    payload,
    createdAt: nowIso(),
  })
  notifyLocalChange()
}

export async function queueLowFeedReport(payload: {
  barnId: string
  kind: string
  picks: unknown
  answers?: unknown
  completionId: string | null
  reportId: string
}): Promise<void> {
  await enqueue('lowFeedReports', payload.reportId, 'upsert', payload)
}

export async function listOutbox(): Promise<OutboxEntry[]> {
  const db = await open()
  const rows = await db.getAll('outbox')
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function removeOutboxEntries(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const db = await open()
  const tx = db.transaction('outbox', 'readwrite')
  await Promise.all(ids.map((id) => tx.store.delete(id)))
  await tx.done
}

/** Forget a queued push that would put an older copy over a newer server row. */
export async function removeStaleOutbox(entity: EntityName, entityId: string, remoteUpdatedAt: string): Promise<void> {
  const stale = (await listOutbox()).filter(
    (entry) =>
      entry.entity === entity &&
      entry.entityId === entityId &&
      outboxLostToServer((entry.payload as { updatedAt?: string } | null)?.updatedAt, remoteUpdatedAt),
  )
  await removeOutboxEntries(stale.map((entry) => entry.id))
}

function freshSettings(deviceId: string): Settings {
  const now = nowIso()
  return {
    id: 'app',
    onboarded: false,
    barnName: '',
    ownerName: '',
    ownerPersonId: null,
    schemaVersion: 1,
    deviceId,
    createdAt: now,
    updatedAt: now,
  }
}

function freshChips(deviceId: string): NoteChip[] {
  const now = nowIso()
  return DEFAULT_CHIPS.map((chip, sort) => ({
    id: crypto.randomUUID(),
    label: chip.label,
    scope: chip.scope,
    sort,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId,
  }))
}

async function writeSnapshot(snap: Snapshot): Promise<void> {
  const db = await open()
  const tx = db.transaction([...STORES], 'readwrite')
  await Promise.all(STORES.map((name) => tx.objectStore(name).clear()))
  await Promise.all([
    ...snap.horses.map((row) => tx.objectStore('horses').put(row)),
    ...snap.people.map((row) => tx.objectStore('people').put(row)),
    ...snap.tasks.map((row) => tx.objectStore('tasks').put(row)),
    ...snap.events.map((row) => tx.objectStore('events').put(row)),
    ...snap.completions.map((row) => tx.objectStore('completions').put(row)),
    ...snap.chips.map((row) => tx.objectStore('chips').put(row)),
    ...(snap.assignments ?? []).map((row) => tx.objectStore('assignments').put(row)),
    ...(snap.members ?? []).map((row) => tx.objectStore('members').put(row)),
    ...(snap.animalFeedings ?? []).map((row) => tx.objectStore('animalFeedings').put(row)),
    ...(snap.animalGear ?? []).map((row) => tx.objectStore('animalGear').put(row)),
    ...(snap.mealItems ?? []).map((row) => tx.objectStore('mealItems').put(row)),
    ...(snap.journalNotes ?? []).map((row) => tx.objectStore('journalNotes').put(row)),
    ...(snap.pastures ?? []).map((row) => tx.objectStore('pastures').put(row)),
    ...(snap.projects ?? []).map((row) => tx.objectStore('projects').put(row)),
    ...(snap.projectSignups ?? []).map((row) => tx.objectStore('projectSignups').put(row)),
    tx.objectStore('settings').put(snap.settings),
    tx.objectStore('outbox').put({
      id: crypto.randomUUID(),
      entity: 'settings',
      entityId: 'app',
      op: 'upsert',
      payload: { note: 'full barn replace', settings: snap.settings },
      createdAt: nowIso(),
    } satisfies OutboxEntry),
  ])
  await tx.done
}

let seeding: Promise<void> | null = null

function ensureSeed(): Promise<void> {
  if (!seeding) {
    seeding = (async () => {
      const db = await open()
      const settings = await db.get('settings', 'app')
      if (settings) return
      const deviceId = crypto.randomUUID()
      await writeSnapshot({
        settings: freshSettings(deviceId),
        horses: [],
        people: [],
        tasks: [],
        events: [],
        completions: [],
        chips: freshChips(deviceId),
      })
    })().finally(() => {
      seeding = null
    })
  }
  return seeding
}

export async function loadSnapshot(): Promise<Snapshot> {
  await ensureSeed()
  const db = await open()
  const [settings, horses, people, tasks, events, completions, chips, assignments, members, feedLines, animalFeedings, rides, animalGear, mealItems, journalNotes, pastures, projects, projectSignups] = await Promise.all([
    db.get('settings', 'app'),
    db.getAll('horses'),
    db.getAll('people'),
    db.getAll('tasks'),
    db.getAll('events'),
    db.getAll('completions'),
    db.getAll('chips'),
    db.getAll('assignments'),
    db.getAll('members'),
    db.getAll('feedLines'),
    db.getAll('animalFeedings'),
    db.getAll('rides'),
    db.getAll('animalGear'),
    db.getAll('mealItems'),
    db.getAll('journalNotes'),
    db.getAll('pastures'),
    db.getAll('projects'),
    db.getAll('projectSignups'),
  ])
  if (!settings) throw new Error('The barn settings did not open.')
  const live = chips.filter((chip) => !chip.deletedAt)
  const old = new Set<string>(OLD_CHIP_LABELS)
  if (live.length > 0 && live.every((chip) => old.has(chip.label))) {
    const db = await open()
    const tx = db.transaction('chips', 'readwrite')
    await tx.objectStore('chips').clear()
    const fresh = freshChips(settings.deviceId)
    await Promise.all(fresh.map((chip) => tx.objectStore('chips').put(chip)))
    await tx.done
    return { settings, horses, people, tasks, events, completions, chips: fresh, assignments, members, feedLines, animalFeedings, rides, animalGear, mealItems, journalNotes, pastures, projects, projectSignups }
  }
  return { settings, horses, people, tasks, events, completions, chips, assignments, members, feedLines, animalFeedings, rides, animalGear, mealItems, journalNotes, pastures, projects, projectSignups }
}

export async function installDemo(): Promise<void> {
  const current = await loadSnapshot()
  await writeSnapshot(buildDemo(new Date(), current.settings.deviceId))
}

export async function resetBarn(): Promise<void> {
  const current = await loadSnapshot()
  const deviceId = current.settings.deviceId
  await writeSnapshot({
    settings: freshSettings(deviceId),
    horses: [],
    people: [],
    tasks: [],
    events: [],
    completions: [],
    chips: freshChips(deviceId),
  })
}

/** Drop every horse, chore, and cached account on this phone. Does not upload that wipe. */
export async function clearLocalBarn(): Promise<void> {
  const db = await open()
  const existing = await db.get('settings', 'app')
  const deviceId = existing?.deviceId || crypto.randomUUID()
  const tx = db.transaction([...STORES], 'readwrite')
  await Promise.all(STORES.map((name) => tx.objectStore(name).clear()))
  await tx.objectStore('settings').put(freshSettings(deviceId))
  await tx.done
  notifyLocalChange()
}

async function putRow<T extends { id: string }>(
  store: Exclude<StoreName, 'outbox' | 'settings'>,
  row: T,
  entity: EntityName,
): Promise<void> {
  const db = await open()
  await db.put(store, row as never)
  await enqueue(entity, row.id, row && 'deletedAt' in row && row.deletedAt ? 'delete' : 'upsert', row)
}

export async function saveSettings(next: Settings): Promise<void> {
  const db = await open()
  const release = releaseJoined
  releaseJoined = false
  const row = release ? { ...next, updatedAt: nowIso() } : preserveJoinedBarn({ ...next, updatedAt: nowIso() }, readMemberBarn())
  await db.put('settings', row)
  await enqueue('settings', 'app', 'upsert', row)
}

export interface AnimalDraft {
  name: string
  type: AnimalType
  typeLabel?: string
  flockCount?: number | null
  feed?: string
  supplements?: string
  sitterNotes?: string
  photoDataUrl?: string | null
}

export interface OnboardInput {
  ownerName: string
  barnName: string
  horseNames: string[]
  others: AnimalDraft[]
  morning: string
  evening: string | null
}

const COLOR_CYCLE: HorseColor[] = [
  'chestnut',
  'bay',
  'black',
  'gray',
  'palomino',
  'buckskin',
  'paint',
  'white',
]

export async function saveOnboarding(input: OnboardInput): Promise<void> {
  const snap = await loadSnapshot()
  const deviceId = snap.settings.deviceId
  const now = nowIso()
  const ownerId = crypto.randomUUID()
  const owner: Person = {
    id: ownerId,
    name: input.ownerName.trim(),
    role: 'owner',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId,
  }
  const horses: Horse[] = [
    ...input.horseNames.map((name, i) => ({
      id: crypto.randomUUID(),
      name: name.trim(),
      type: 'horse' as const,
      color: COLOR_CYCLE[i] ?? 'chestnut',
      notes: '',
      feed: '',
      supplements: '',
      sitterNotes: '',
      photoDataUrl: null,
      archived: false,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncStatus: 'local' as const,
      deviceId,
    })),
    ...input.others
      .filter((animal) => animal.name.trim() || animal.type === 'chicken')
      .map((animal) => ({
        id: crypto.randomUUID(),
        name: animal.name.trim() || (animal.type === 'chicken' ? 'Chickens' : ''),
        type: animal.type,
        typeLabel: animal.type === 'other' ? animal.typeLabel?.trim() ?? '' : '',
        flockCount: animal.type === 'chicken' && animal.flockCount ? animal.flockCount : null,
        color: animalColor(animal.type),
        notes: '',
        feed: animal.feed?.trim() ?? '',
        supplements: animal.supplements?.trim() ?? '',
        sitterNotes: animal.sitterNotes?.trim() ?? '',
        photoDataUrl: animal.photoDataUrl ?? null,
        archived: false,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        syncStatus: 'local' as const,
        deviceId,
      })),
  ]
  const kept = animalsKept(horses)
  await writeSnapshot({
    settings: {
      ...snap.settings,
      onboarded: true,
      barnName: input.barnName.trim(),
      ownerName: input.ownerName.trim(),
      ownerPersonId: ownerId,
      timezone: snap.settings.timezone || browserTimeZone(),
      updatedAt: now,
    },
    horses: kept,
    people: [owner],
    tasks: [],
    events: [],
    completions: [],
    chips: snap.chips.filter((c) => !c.deletedAt).length
      ? snap.chips
      : freshChips(deviceId),
  })
}

/** Saves the shared feeding schedule. Other chores do not block it, and a failed write is reported. */
export async function ensureFeedingSchedule(schedule: FeedingSchedule): Promise<void> {
  const snap = await loadSnapshot()
  const now = nowIso()
  const today = localDate()
  const plan = planFeedingSchedule({
    schedule,
    existing: snap.tasks,
    today,
    now,
    deviceId: snap.settings.deviceId,
    id: () => crypto.randomUUID(),
  })
  for (const id of plan.deleteIds) await softDelete('tasks', id)
  for (const task of plan.save) await saveTask(task)
  const saved = await loadSnapshot()
  for (const task of plan.save) {
    const row = saved.tasks.find((item) => item.id === task.id && !item.deletedAt)
    if (!row || row.time !== task.time) throw new Error('Could not save the feeding schedule.')
  }
}

/** Morning and evening feeds from setup. Other chores already on the list do not skip this. */
export async function ensureDefaultFeeds(morning: string, evening: string | null): Promise<void> {
  if (!morning.trim()) throw new Error('Add a morning feeding time.')
  const snap = await loadSnapshot()
  const now = nowIso()
  const today = localDate()
  const tasks = plannedSetupFeeds({
    existing: snap.tasks,
    morning,
    evening,
    today,
    now,
    deviceId: snap.settings.deviceId,
    id: () => crypto.randomUUID(),
  })
  for (const task of tasks) await saveTask(task)
  const saved = await loadSnapshot()
  const live = saved.tasks.filter((task) => !task.deletedAt)
  if (!live.some((task) => task.kind === 'feeding' && task.title === 'Morning feed' && task.time === morning)) {
    throw new Error('Could not save the morning feeding.')
  }
  if (evening && !live.some((task) => task.kind === 'feeding' && task.title === 'Evening feed' && task.time === evening)) {
    throw new Error('Could not save the evening feeding.')
  }
}

export async function saveHorse(horse: Horse): Promise<void> {
  await putRow('horses', { ...horse, updatedAt: nowIso(), syncStatus: 'local' }, 'horses')
}

export async function savePerson(person: Person): Promise<void> {
  await putRow('people', { ...person, updatedAt: nowIso(), syncStatus: 'local' }, 'people')
}

export async function saveTask(task: Task): Promise<void> {
  const row: Task = {
    ...task,
    alerts: task.alerts !== false,
    medDays: task.kind === 'med' ? task.medDays : null,
    dose: task.kind === 'med' ? task.dose : null,
    updatedAt: nowIso(),
    syncStatus: 'local',
  }
  await putRow('tasks', row, 'tasks')
}

export async function saveEvent(event: BarnEvent): Promise<void> {
  await putRow('events', { ...event, updatedAt: nowIso(), syncStatus: 'local' }, 'events')
}

export async function saveChip(chip: NoteChip): Promise<void> {
  await putRow('chips', { ...chip, updatedAt: nowIso(), syncStatus: 'local' }, 'chips')
}

export async function saveAssignment(row: TaskAssignment): Promise<void> {
  await putRow('assignments', { ...row, updatedAt: nowIso(), syncStatus: 'local' }, 'assignments')
}

export async function putRide(row: Ride): Promise<void> {
  const db = await open()
  await db.put('rides', row)
  notifyLocalChange()
}

export async function saveFeedLine(row: FeedLine): Promise<void> {
  await putRow('feedLines', { ...row, updatedAt: nowIso(), syncStatus: 'local' }, 'feedLines')
}

export async function saveAnimalFeeding(row: AnimalFeeding): Promise<void> {
  await putRow('animalFeedings', { ...row, updatedAt: nowIso(), syncStatus: 'local' }, 'animalFeedings')
}

export async function saveAnimalGear(row: AnimalGear): Promise<void> {
  await putRow('animalGear', { ...row, updatedAt: nowIso(), syncStatus: 'local' }, 'animalGear')
}

export async function saveMealItem(row: MealItem): Promise<void> {
  await putRow('mealItems', { ...row, updatedAt: nowIso(), syncStatus: 'local' }, 'mealItems')
}

export async function saveJournalNote(row: import('../domain/types').JournalNote): Promise<void> {
  await putRow('journalNotes', { ...row, updatedAt: nowIso(), syncStatus: 'local' }, 'journalNotes')
}

export async function savePasture(row: import('../domain/types').Pasture): Promise<void> {
  await putRow('pastures', { ...row, updatedAt: nowIso(), syncStatus: 'local' }, 'pastures')
}

export async function saveProject(row: import('../domain/types').Project): Promise<void> {
  await putRow('projects', { ...row, updatedAt: nowIso(), syncStatus: 'local' }, 'projects')
}

export async function saveProjectSignup(row: import('../domain/types').ProjectSignup): Promise<void> {
  await putRow('projectSignups', { ...row, updatedAt: nowIso(), syncStatus: 'local' }, 'projectSignups')
}

/** A pulled meal or gear row. A newer phone copy, or one still queued, is left in place. */
async function applyRemoteCareRows<T extends { id: string; updatedAt: string; deletedAt: string | null }>(
  store: 'mealItems' | 'animalGear' | 'journalNotes' | 'pastures' | 'projects' | 'projectSignups',
  rows: T[],
  adoptTies: boolean,
): Promise<void> {
  if (rows.length === 0) return
  const db = await open()
  const pending = new Set((await listOutbox()).filter((entry) => entry.entity === store).map((entry) => entry.entityId))
  let changed = false
  for (const row of rows) {
    const current = await db.get(store, row.id)
    const decision = carePullDecision({
      localUpdatedAt: current?.updatedAt ?? null,
      remoteUpdatedAt: row.updatedAt,
      pending: pending.has(row.id),
      adoptTies,
    })
    if (decision === 'keep') continue
    await db.put(store, { ...row, syncStatus: 'synced' } as never)
    if (current) await removeStaleOutbox(store, row.id, row.updatedAt)
    changed = true
  }
  if (changed) notifyLocalChange()
}

export async function applyRemoteGear(rows: AnimalGear[], adoptTies = false): Promise<void> {
  await applyRemoteCareRows('animalGear', rows, adoptTies)
}

export async function applyRemoteMeals(rows: MealItem[], adoptTies = false): Promise<void> {
  await applyRemoteCareRows('mealItems', rows, adoptTies)
}

export async function applyRemoteJournalNotes(rows: import('../domain/types').JournalNote[], adoptTies = false): Promise<void> {
  await applyRemoteCareRows('journalNotes', rows, adoptTies)
}

export async function applyRemotePastures(rows: import('../domain/types').Pasture[], adoptTies = false): Promise<void> {
  await applyRemoteCareRows('pastures', rows, adoptTies)
}

export async function applyRemoteProjects(rows: import('../domain/types').Project[], adoptTies = false): Promise<void> {
  await applyRemoteCareRows('projects', rows, adoptTies)
}

export async function applyRemoteProjectSignups(rows: import('../domain/types').ProjectSignup[], adoptTies = false): Promise<void> {
  await applyRemoteCareRows('projectSignups', rows, adoptTies)
}

/** A newer server row replaces the phone copy. A tie stays local unless this pull is adopting an empty write. */
export async function applyRemoteAnimalFeedings(rows: AnimalFeeding[], adoptTies = false): Promise<void> {
  if (rows.length === 0) return
  const db = await open()
  let changed = false
  for (const row of rows) {
    const current = await db.get('animalFeedings', row.id)
    if (current && keepLocalStamp(current.updatedAt, row.updatedAt, adoptTies)) continue
    await db.put('animalFeedings', { ...row, syncStatus: 'synced' })
    changed = true
  }
  if (changed) notifyLocalChange()
}

/** Signed-in members for the assign list. Not uploaded from this phone. */
export async function saveMembers(rows: BarnMember[]): Promise<void> {
  const db = await open()
  const tx = db.transaction('members', 'readwrite')
  await tx.store.clear()
  await Promise.all(rows.map((row) => tx.store.put(row)))
  await tx.done
  notifyLocalChange()
}

function keptLocalMedia(store: string, current: object, incoming: object): object {
  if (store === 'horses') {
    const local = current as { photoDataUrl?: string | null }
    const next = incoming as { photoDataUrl?: string | null }
    if (!next.photoDataUrl && local.photoDataUrl) return { ...next, photoDataUrl: local.photoDataUrl }
  }
  if (store === 'feedLines') {
    const local = current as { photos?: { slot: number; dataUrl: string | null; path: string | null }[] }
    const next = incoming as { photos?: { slot: number; dataUrl: string | null; path: string | null }[] }
    if (Array.isArray(next.photos) && Array.isArray(local.photos)) {
      return {
        ...next,
        photos: next.photos.map((photo) => {
          const prev = local.photos?.find((item) => item.slot === photo.slot && item.path && item.path === photo.path)
          return { ...photo, dataUrl: photo.dataUrl || prev?.dataUrl || null }
        }),
      }
    }
  }
  return incoming
}

/** Insert rows the phone does not already have. A newer server row replaces the local copy. */
export async function importMissingRows(rows: {
  horses?: Horse[]
  people?: Person[]
  tasks?: Task[]
  events?: BarnEvent[]
  completions?: Completion[]
  chips?: NoteChip[]
  assignments?: TaskAssignment[]
  feedLines?: FeedLine[]
  animalFeedings?: AnimalFeeding[]
}, adoptTies = false): Promise<void> {
  const db = await open()
  const stores = [
    ['horses', rows.horses ?? []],
    ['people', rows.people ?? []],
    ['tasks', rows.tasks ?? []],
    ['events', rows.events ?? []],
    ['completions', rows.completions ?? []],
    ['chips', rows.chips ?? []],
    ['assignments', rows.assignments ?? []],
    ['feedLines', rows.feedLines ?? []],
    ['animalFeedings', rows.animalFeedings ?? []],
  ] as const
  let changed = false
  for (const [store, incoming] of stores) {
    if (incoming.length === 0) continue
    const have = new Set((await db.getAllKeys(store)).map(String))
    for (const row of incoming) {
      if (!have.has(row.id)) {
        await db.put(store, row as never)
        changed = true
        continue
      }
      if (!('deletedAt' in row) || !('updatedAt' in row)) continue
      const current = await db.get(store, row.id)
      const replace = current
        ? (adoptTies
          ? serverStampCoversLocal(current.updatedAt, row.updatedAt)
          : remoteCopyWins(current.updatedAt, row.updatedAt))
        : false
      if (current && replace) {
        await db.put(store, keptLocalMedia(store, current, { ...row, syncStatus: 'synced' }) as never)
        await removeStaleOutbox(store, row.id, row.updatedAt)
        changed = true
        continue
      }
      if (current && shouldApplyRemoteDelete(current, row)) {
        await db.put(store, {
          ...current,
          deletedAt: row.deletedAt,
          updatedAt: row.updatedAt,
          syncStatus: 'synced',
        } as never)
        changed = true
      }
    }
  }
  if (changed) notifyLocalChange()
}

/** A newer server row can turn alerts on or off. The phone keeps its copy when it saved later. */
export function shouldApplyRemoteAlerts(
  local: { alerts: boolean; updatedAt: string },
  remote: { alerts: boolean; updatedAt: string },
): boolean {
  if (local.alerts === remote.alerts) return false
  return remote.updatedAt > local.updatedAt
}

/** Copy the alerts switch onto a chore this phone already has, when the server row is newer. */
export async function applyRemoteTaskAlerts(
  rows: { id: string; alerts: boolean; updatedAt: string }[],
): Promise<void> {
  if (rows.length === 0) return
  const db = await open()
  let changed = false
  for (const row of rows) {
    const current = await db.get('tasks', row.id)
    if (!current || !shouldApplyRemoteAlerts(current, row)) continue
    await db.put('tasks', {
      ...current,
      alerts: row.alerts,
      updatedAt: row.updatedAt,
      syncStatus: 'synced',
    })
    changed = true
  }
  if (changed) notifyLocalChange()
}

/** Copy a shared photo path onto an animal this phone already has. Does not clear the local photo. */
export async function applyRemoteAnimalVets(
  rows: {
    id: string
    vetName: string
    vetPhone: string
    farrierName: string
    farrierPhone: string
    dentistName: string
    dentistPhone: string
    updatedAt: string
  }[],
): Promise<void> {
  if (rows.length === 0) return
  const db = await open()
  let changed = false
  for (const row of rows) {
    const current = await db.get('horses', row.id)
    if (!current || current.updatedAt > row.updatedAt) continue
    const same =
      (current.vetName ?? '') === row.vetName &&
      (current.vetPhone ?? '') === row.vetPhone &&
      (current.farrierName ?? '') === row.farrierName &&
      (current.farrierPhone ?? '') === row.farrierPhone &&
      (current.dentistName ?? '') === row.dentistName &&
      (current.dentistPhone ?? '') === row.dentistPhone
    if (same) continue
    await db.put('horses', {
      ...current,
      vetName: row.vetName,
      vetPhone: row.vetPhone,
      farrierName: row.farrierName,
      farrierPhone: row.farrierPhone,
      dentistName: row.dentistName,
      dentistPhone: row.dentistPhone,
      updatedAt: row.updatedAt,
      syncStatus: 'synced',
    })
    changed = true
  }
  if (changed) notifyLocalChange()
}

/** A newer server feed line replaces the phone copy. A local photo stays when the path matches. */
function keepLocalStamp(localUpdatedAt: string, remoteUpdatedAt: string, adoptTies: boolean): boolean {
  if (adoptTies) return !serverStampCoversLocal(localUpdatedAt, remoteUpdatedAt)
  return localUpdatedAt >= remoteUpdatedAt
}

export async function applyRemoteFeedLines(rows: FeedLine[], adoptTies = false): Promise<void> {
  if (rows.length === 0) return
  const db = await open()
  let changed = false
  for (const row of rows) {
    const current = await db.get('feedLines', row.id)
    if (!current || keepLocalStamp(current.updatedAt, row.updatedAt, adoptTies)) continue
    const photos = row.photos.map((photo) => {
      const prev = current.photos.find((item) => item.slot === photo.slot && item.path && item.path === photo.path)
      return { ...photo, dataUrl: prev?.dataUrl ?? null }
    })
    await db.put('feedLines', { ...row, photos, syncStatus: 'synced' })
    changed = true
  }
  if (changed) notifyLocalChange()
}

export async function applyRemoteAnimalPhotos(rows: { id: string; photoPath: string | null }[]): Promise<void> {
  const db = await open()
  for (const row of rows) {
    const current = await db.get('horses', row.id)
    if (!current) continue
    const photo = mergeAnimalPhoto(current, row)
    if (photo.photoPath === (current.photoPath ?? null) && photo.photoDataUrl === (current.photoDataUrl ?? null)) continue
    await db.put('horses', { ...current, photoPath: photo.photoPath, photoDataUrl: photo.photoDataUrl })
  }
}

/**
 * Hide a second copy of the same chore. The extra row is soft-deleted and queued,
 * so the server learns deleted_at from this login. Nothing is hard-deleted.
 * Completions and in-app notices move onto the kept row.
 * Calendar events do not store a task id.
 */
export async function collapseDuplicateTasks(
  serverTaskIds?: Iterable<string>,
  serverChipIds?: Iterable<string>,
  serverAnimalIds?: Iterable<string>,
  serverPeopleIds?: Iterable<string>,
): Promise<boolean> {
  const snap = await loadSnapshot()
  const today = localDate()
  const plan = planDuplicateCleanup({
    tasks: snap.tasks,
    completions: snap.completions,
    chips: snap.chips,
    horses: snap.horses,
    people: snap.people,
    serverTaskIds,
    serverChipIds,
    serverAnimalIds,
    serverPeopleIds,
    today,
  })
  const animalOnServer = serverAnimalIds ? new Set(serverAnimalIds) : null
  const personOnServer = serverPeopleIds ? new Set(serverPeopleIds) : null
  const taskOnServer = serverTaskIds ? new Set(serverTaskIds) : null
  const chipOnServer = serverChipIds ? new Set(serverChipIds) : null
  if (
    plan.retireTaskIds.length === 0 &&
    plan.retireChipIds.length === 0 &&
    plan.retireAnimalIds.length === 0 &&
    plan.retirePersonIds.length === 0 &&
    plan.completionUpdates.length === 0
  ) {
    return false
  }
  for (const update of plan.completionUpdates) {
    const row = snap.completions.find((item) => item.id === update.id)
    if (!row) continue
    const taskId = update.taskId
    const horseIds = remapIds(row.horseIds, plan.animalRedirect)
    const personId = row.personId ? (plan.personRedirect[row.personId] ?? row.personId) : row.personId
    if (row.taskId !== taskId || horseIds.join() !== row.horseIds.join() || personId !== row.personId) {
      await putRow('completions', { ...row, taskId, horseIds, personId }, 'completions')
    }
  }
  for (const task of snap.tasks) {
    if (plan.retireTaskIds.includes(task.id)) continue
    const horseIds = remapIds(task.horseIds, plan.animalRedirect)
    if (horseIds.join() !== (task.horseIds ?? []).join()) await putRow('tasks', { ...task, horseIds }, 'tasks')
  }
  for (const event of snap.events) {
    const horseIds = remapIds(event.horseIds, plan.animalRedirect)
    if (horseIds.join() !== (event.horseIds ?? []).join()) await putRow('events', { ...event, horseIds }, 'events')
  }
  if (snap.settings.ownerPersonId && plan.personRedirect[snap.settings.ownerPersonId]) {
    await saveSettings({ ...snap.settings, ownerPersonId: plan.personRedirect[snap.settings.ownerPersonId] ?? null })
  }
  const notices = await listNotices()
  for (const notice of notices) {
    const next = notice.taskId ? plan.taskRedirect[notice.taskId] : undefined
    if (next) await saveNotice({ ...notice, taskId: next })
  }
  const marks = await listAlertMarks()
  for (const mark of marks) {
    const splitAt = mark.id.indexOf(':')
    if (splitAt < 0) continue
    const next = plan.taskRedirect[mark.id.slice(0, splitAt)]
    if (!next) continue
    const id = `${next}${mark.id.slice(splitAt)}`
    if (id === mark.id) continue
    const db = await open()
    await db.delete('alertMarks', mark.id)
    const existing = await db.get('alertMarks', id)
    if (!existing) await db.put('alertMarks', { ...mark, id })
  }
  for (const id of plan.retireTaskIds) await retireRow('tasks', id, !taskOnServer || taskOnServer.has(id))
  for (const id of plan.retireChipIds) await retireRow('chips', id, !chipOnServer || chipOnServer.has(id))
  for (const id of plan.retireAnimalIds) await retireRow('horses', id, !animalOnServer || animalOnServer.has(id))
  for (const id of plan.retirePersonIds) await retireRow('people', id, !personOnServer || personOnServer.has(id))
  return true
}

/** Soft-delete. Rows the server has never stored are hidden on this phone only, so a helper does not upload them. */
async function retireRow(
  store: 'horses' | 'people' | 'tasks' | 'events' | 'completions' | 'chips',
  id: string,
  onServer: boolean,
): Promise<void> {
  if (onServer) {
    await softDelete(store, id)
    return
  }
  const db = await open()
  const row = await db.get(store, id)
  if (!row || row.deletedAt) return
  await db.put(store, { ...row, deletedAt: nowIso(), updatedAt: nowIso(), syncStatus: 'local' } as never)
  notifyLocalChange()
}

export async function addChip(label: string): Promise<void> {
  const snap = await loadSnapshot()
  const clean = label.trim()
  if (!clean) return
  const sorts = snap.chips.filter((c) => !c.deletedAt).map((c) => c.sort)
  const sort = (sorts.length ? Math.max(...sorts) : -1) + 1
  const now = nowIso()
  await saveChip({
    id: crypto.randomUUID(),
    label: clean,
    sort,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: snap.settings.deviceId,
  })
}

export async function softDelete(
  store: 'horses' | 'people' | 'tasks' | 'events' | 'completions' | 'chips',
  id: string,
): Promise<void> {
  const db = await open()
  const row = await db.get(store, id)
  if (!row || row.deletedAt) return
  const next = { ...row, deletedAt: nowIso(), updatedAt: nowIso(), syncStatus: 'local' as const }
  await db.put(store, next as never)
  await enqueue(store, id, 'delete', next)
}

export interface CompleteInput {
  horseIds: string[]
  waterFilled: boolean
  stallsCleaned: boolean
  waterChecked?: boolean
  chips: string[]
  chipHorses?: { label: string; horseNames: string[] }[]
  note: string
  photoDataUrl?: string | null
  personName?: string | null
  /** given, not_given, or skipped. A blank dose never counts as logged. */
  result?: string | null
}

export async function setCompletionPhoto(
  id: string,
  photo: { photoDataUrl: string | null; photoPath: string | null },
): Promise<void> {
  const db = await open()
  const row = await db.get('completions', id)
  if (!row) return
  await putRow(
    'completions',
    { ...row, photoDataUrl: photo.photoDataUrl, photoPath: photo.photoPath, updatedAt: nowIso(), syncStatus: 'local' },
    'completions',
  )
}

export async function completeTask(
  taskId: string,
  date: string,
  input: CompleteInput,
): Promise<Completion | null> {
  const snap = await loadSnapshot()
  const task = snap.tasks.find((t) => t.id === taskId && !t.deletedAt)
  if (!task) return null
  const horses = snap.horses.filter((h) => !h.deletedAt)
  const chosen = input.horseIds.filter((id) => id !== '*')
  const names =
    chosen.length === 0
      ? ['Whole barn']
      : chosen.map((id) => horses.find((h) => h.id === id)?.name ?? 'Horse')
  const person =
    snap.people.find((p) => p.id === snap.settings.ownerPersonId && !p.deletedAt) ?? null
  const med =
    task.kind === 'med' && task.medDays
      ? {
          medDay:
            Math.round(
              (new Date(date + 'T12:00:00').getTime() -
                new Date(task.startDate + 'T12:00:00').getTime()) /
                86_400_000,
            ) + 1,
          medTotal: task.medDays,
        }
      : { medDay: null, medTotal: null }
  const now = nowIso()
  const row: Completion = {
    id: crypto.randomUUID(),
    taskId,
    date,
    horseIds: chosen,
    titleSnapshot: task.title,
    kindSnapshot: task.kind,
    horseNamesSnapshot: names,
    waterFilled: task.kind === 'feeding' ? input.waterFilled : false,
    stallsCleaned: task.kind === 'feeding' ? input.stallsCleaned : false,
    waterChecked: isFeedingCheckoff(task.kind) ? Boolean(input.waterChecked) : false,
    chips: input.chips,
    note: input.note.trim(),
    doseLogged: doseWasLogged(task.kind, task.dose, input.result),
    result: input.result ?? null,
    doseSnapshot: task.dose,
    medDay: med.medDay,
    medTotal: med.medTotal,
    personId:
      input.personName?.trim() && person && person.name.trim().toLowerCase() === input.personName.trim().toLowerCase()
        ? person.id
        : null,
    personNameSnapshot: input.personName?.trim() || null,
    chipHorses: input.chipHorses ?? [],
    photoDataUrl: input.photoDataUrl ?? null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: snap.settings.deviceId,
  }
  await putRow('completions', row, 'completions')
  const stillOpen = openHorseIds(task, snap.horses, [...snap.completions, row], date, snap.animalFeedings ?? [])
  const today = localDate()
  let first: string | null = null
  for (let i = 0; i < 62; i++) {
    const d = addDays(today, i)
    if (occursOn(task, d)) {
      first = d
      break
    }
  }
  if (stillOpen.length === 0 && task.pinToTodayOn && first === date) {
    await saveTask({ ...task, pinToTodayOn: null })
  }
  // WHO FED?? notices are not deleted here. The bell hides them while the chore is checked off,
  // on every phone, and shows them again if the check-off is undone.
  await saveNotice({
    id: doneNoticeId(row.id),
    barnId: snap.settings.barnId ?? null,
    kind: 'done',
    body: doneLine(row),
    taskId,
    createdAt: now,
    read: false,
  })
  const next = await loadSnapshot()
  const lists = buildToday(next, new Date())
  const still =
    lists.overdue.length +
    lists.overdueEvents.length +
    lists.feeding.length +
    lists.care.length +
    lists.other.length +
    lists.extras.filter((item) => item.task.alerts !== false).length +
    lists.appointments.length
  if (still === 0) {
    await saveNotice({
      id: crypto.randomUUID(),
      barnId: snap.settings.barnId ?? null,
      kind: 'all_done',
      body: 'All done for today.',
      taskId: null,
      createdAt: nowIso(),
      read: false,
    })
  }
  return row
}

export async function updateCompletion(row: Completion): Promise<void> {
  await putRow('completions', { ...row, updatedAt: nowIso(), syncStatus: 'local' }, 'completions')
}

export async function queueLowFeedClear(reportId: string): Promise<void> {
  await enqueue('lowFeedClears', reportId, 'upsert', { id: reportId })
}

export async function queueWaterResolve(payload: { id: string; barnId: string; taskId: string | null; body: string }): Promise<void> {
  await enqueue('waterResolves', payload.id, 'upsert', payload)
}

/** A Water on fill. The reminder id keeps each fill its own Done row. No chore is created. */
export async function recordWaterFill(input: {
  reminderId: string
  date: string
  note: string
  personName: string
}): Promise<Completion> {
  const snap = await loadSnapshot()
  const now = nowIso()
  const row: Completion = {
    id: crypto.randomUUID(),
    taskId: input.reminderId,
    date: input.date,
    horseIds: [],
    titleSnapshot: 'Water trough',
    kindSnapshot: 'care',
    horseNamesSnapshot: [],
    waterFilled: false,
    stallsCleaned: false,
    waterChecked: false,
    chips: [],
    note: input.note.trim(),
    doseLogged: false,
    doseSnapshot: null,
    medDay: null,
    medTotal: null,
    personId: null,
    personNameSnapshot: input.personName.trim() || null,
    chipHorses: [],
    photoDataUrl: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: snap.settings.deviceId,
  }
  await putRow('completions', row, 'completions')
  await saveNotice({
    id: crypto.randomUUID(),
    barnId: snap.settings.barnId ?? null,
    kind: 'done',
    body: input.note.trim() || doneLine(row),
    taskId: null,
    createdAt: now,
    read: false,
  })
  return row
}

export function doneLine(row: Completion): string {
  const who = row.personNameSnapshot || 'Someone'
  const when = formatClock(row.createdAt)
  if (row.titleSnapshot.trim().toLowerCase().startsWith('low on ') && row.titleSnapshot.trim().toLowerCase().endsWith(' feed')) {
    const animals = row.horseNamesSnapshot.filter((name) => name && name !== 'Whole barn' && name !== 'All horses')
    const feeds = [...row.chips, row.note].map((item) => item.trim()).filter(Boolean)
    const herd = animals.join(', ') || 'the barn'
    return feeds.length > 0 ? `${who} got feed for ${herd} (${feeds.join(', ')}).` : `${who} got feed for ${herd}.`
  }
  if (isWaterFinishedLine(row.note)) return row.note.trim()
  const checked = isFeedingCheckoff(row.kindSnapshot)
    ? feedingDoneText({
        title: row.titleSnapshot,
        who,
        when,
        waterChecked: Boolean(row.waterChecked),
      })
    : null
  if (checked) {
    const rest = [row.stallsCleaned ? 'Stalls cleaned' : '', row.chips.join(' · '), row.note].filter(Boolean)
    return rest.length ? `${checked} · ${rest.join(' · ')}` : checked
  }
  const verb = row.kindSnapshot === 'feeding' ? 'Fed' : row.kindSnapshot === 'extra' ? 'Logged' : 'Done'
  const extra = [
    row.waterFilled ? 'Water filled' : '',
    row.stallsCleaned ? 'Stalls cleaned' : '',
    row.chips.join(' · '),
    row.note,
  ].filter(Boolean)
  return `${verb} by ${who} at ${when}${extra.length ? ` · ${extra.join(' · ')}` : ''}`
}

export async function saveNotice(notice: Notice): Promise<void> {
  const db = await open()
  await db.put('notices', notice)
}

export async function listNotices(): Promise<Notice[]> {
  const db = await open()
  const rows = await db.getAll('notices')
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function saveSitterLink(link: SitterLink): Promise<void> {
  const db = await open()
  await db.put('sitterLinks', link)
}

export async function listSitterLinks(): Promise<SitterLink[]> {
  const db = await open()
  return db.getAll('sitterLinks')
}

export async function listStoredAnimalPhotos(animalId: string): Promise<import('../domain/animalGallery').AnimalGalleryPhoto[]> {
  const db = await open()
  const rows = await db.getAll('animalPhotos')
  return rows.filter((row) => row.animalId === animalId)
}

export async function writeAnimalPhoto(row: import('../domain/animalGallery').AnimalGalleryPhoto): Promise<void> {
  const db = await open()
  await db.put('animalPhotos', row)
}

export async function deleteStoredAnimalPhoto(id: string): Promise<void> {
  const db = await open()
  await db.delete('animalPhotos', id)
}

export async function listAlertMarks(): Promise<AlertMark[]> {
  const db = await open()
  return db.getAll('alertMarks')
}

export async function getAlertMark(id: string): Promise<AlertMark | undefined> {
  const db = await open()
  return db.get('alertMarks', id)
}

export async function saveAlertMark(mark: AlertMark): Promise<void> {
  const db = await open()
  await db.put('alertMarks', mark)
}

export async function setEventAttended(id: string, attended: boolean): Promise<void> {
  const db = await open()
  const row = await db.get('events', id)
  if (!row) return
  await saveEvent({ ...row, attended })
}

export function newId(): string {
  return crypto.randomUUID()
}
