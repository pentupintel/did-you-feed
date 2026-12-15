/** Sync-ready records. Round 1 never leaves this phone.
 *  Round 2 can upload the same rows (and the outbox) to Supabase
 *  without renaming fields or rewriting screens.
 */

export type SyncStatus = 'local' | 'pending' | 'synced'

export interface SyncFields {
  id: string
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  syncStatus: SyncStatus
  deviceId: string
}

export type HorseColor =
  | 'chestnut'
  | 'bay'
  | 'black'
  | 'gray'
  | 'palomino'
  | 'buckskin'
  | 'paint'
  | 'white'

/** Horses are the default. Other animals share the same profile and chore list. */
export type AnimalType = 'horse' | 'cow' | 'donkey' | 'pig' | 'chicken' | 'goat' | 'dog' | 'cat' | 'rabbit' | 'other'

export interface Horse extends SyncFields {
  name: string
  color: HorseColor
  notes: string
  archived: boolean
  /** Missing on older rows. Those are horses. */
  type?: AnimalType
  /** Used when type is other, for example "Donkey". */
  typeLabel?: string
  /** Chicken flocks are one animal. The count is how many birds, not extra barn slots. */
  flockCount?: number | null
  photoDataUrl?: string | null
  /** Shared photo in the private animal-photos bucket. Empty until it has been uploaded. */
  photoPath?: string | null
  feed?: string
  supplements?: string
  /** When true, each feeding chore has its own grain, hay, supplements, and medications. */
  feedByTime?: boolean
  /** Plain-language instructions for a sitter. */
  sitterNotes?: string
  /** Stall text. Empty until someone fills it. Notes are not copied here. */
  stall?: string | null
  /** Turnout text. Empty until someone fills it. */
  turnout?: string | null
  /** Optional. Each animal can have different people. Vet is the emergency contact. */
  vetName?: string | null
  vetPhone?: string | null
  farrierName?: string | null
  farrierPhone?: string | null
  dentistName?: string | null
  dentistPhone?: string | null
  /** Only used when the barn has Pastures turned on. Empty means "No pasture". */
  pastureId?: string | null
}

/** One thing this horse eats, with up to three photos of the bag. */
export interface FeedLinePhoto {
  slot: number
  dataUrl: string | null
  path: string | null
}

export interface FeedLine extends SyncFields {
  horseId: string
  position: number
  text: string
  photos: FeedLinePhoto[]
}

/** One animal's feed for one feeding chore. Blank fields are hidden outside the editor. */
export interface AnimalFeeding extends SyncFields {
  horseId: string
  taskId: string
  grain: string
  hay: string
  supplements: string
  medications: string
}

export const ANIMAL_CHOICES: { type: AnimalType; label: string }[] = [
  { type: 'horse', label: 'Horse' },
  { type: 'cow', label: 'Cows' },
  { type: 'donkey', label: 'Donkeys' },
  { type: 'pig', label: 'Pigs' },
  { type: 'chicken', label: 'Chickens' },
  { type: 'goat', label: 'Goats' },
  { type: 'dog', label: 'Dogs' },
  { type: 'cat', label: 'Cats' },
  { type: 'rabbit', label: 'Rabbits' },
  { type: 'other', label: 'Other' },
]

export function animalType(animal: Horse): AnimalType {
  return animal.type ?? 'horse'
}

export function animalLabel(animal: Horse): string {
  const type = animalType(animal)
  if (type === 'horse') return 'Horse'
  if (type === 'cow') return 'Cow'
  if (type === 'donkey') return 'Donkey'
  if (type === 'pig') return 'Pigs'
  if (type === 'chicken') return animal.flockCount ? `Chickens · ${animal.flockCount}` : 'Chickens'
  if (type === 'goat') return 'Goat'
  if (type === 'dog') return 'Dog'
  if (type === 'cat') return 'Cat'
  if (type === 'rabbit') return 'Rabbit'
  return animal.typeLabel?.trim() || 'Other'
}

export function animalColor(type: AnimalType): HorseColor {
  if (type === 'cow') return 'buckskin'
  if (type === 'donkey') return 'gray'
  if (type === 'pig') return 'chestnut'
  if (type === 'chicken') return 'palomino'
  if (type === 'goat') return 'buckskin'
  if (type === 'dog') return 'bay'
  if (type === 'cat') return 'gray'
  if (type === 'rabbit') return 'white'
  if (type === 'other') return 'paint'
  return 'chestnut'
}

export interface Person extends SyncFields {
  name: string
  /** A name on this phone. Not a login. Round 2 may attach an account. */
  role: 'owner' | 'helper'
}

export type TaskKind = 'feeding' | 'hay' | 'care' | 'other' | 'extra' | 'med'

export type Repeat =
  | { type: 'once' }
  | { type: 'daily' }
  | { type: 'weekdays'; days: number[] }
  | { type: 'dates'; dates: string[] }

export interface Task extends SyncFields {
  title: string
  kind: TaskKind
  /** Empty means the whole barn (every horse that isn't hidden). */
  horseIds: string[]
  /** Local HH:mm. Null means anytime. */
  time: string | null
  startDate: string
  repeat: Repeat
  /** YYYY-MM-DD the "Add to Today list now" checkbox was used for. */
  pinToTodayOn: string | null
  showOnCalendar: boolean
  /** False skips overdue, the red day, and WHO FED??. New extras default to on. */
  alerts: boolean
  medDays: number | null
  dose: string | null
  notes: string
  /** Set from the chore picker. A renamed water trough still uses this. */
  choreType?: string | null
  /** Repeats only through this date, inclusive. */
  endDate?: string | null
  /** Occurs this many days starting on startDate. */
  spanDays?: number | null
  /** Days a repeating task should not appear. The task itself stays. */
  skipDates?: string[]
  /** Auth user who added the task. Null on chores from before this was recorded. */
  createdBy?: string | null
  /** Auth user who soft-deleted the task. */
  deletedBy?: string | null
  /** Default person for every occurrence. Null means anyone. */
  assigneePersonId?: string | null
  assigneeName?: string | null
}

/** One day of a repeating chore: who does it, and optional time and notes. */
export interface TaskAssignment extends SyncFields {
  taskId: string
  date: string
  personId: string | null
  assigneeName: string | null
  /** Null keeps the chore's usual time. */
  time: string | null
  /** Null keeps the chore's usual notes. */
  notes: string | null
}

/** A signed-in barn member, including a family login. Not a sitter link. */
export interface BarnMember {
  id: string
  name: string
  removedAt: string | null
  userId?: string | null
  role?: 'owner' | 'helper' | 'sitter' | null
  coOwner?: boolean | null
}

export type RideType = 'arena' | 'trail' | 'lesson' | 'barrels' | 'other'

/** One ride of one horse. deletedAt is a soft delete. */
export interface Ride extends SyncFields {
  barnId: string
  horseId: string
  /** A barn member. Null when the rider was typed in as Other. */
  riderMemberId: string | null
  /** Free-text rider. Used when riderMemberId is null. */
  riderName?: string | null
  riddenOn: string
  rideType: RideType | null
  rideTypeOther: string
  minutes: number | null
  /** Optional short note. Missing on older rides. */
  note?: string | null
  createdBy: string
}

export type EventType = 'vet' | 'farrier' | 'dentist' | 'show' | 'other' | 'chore'

export interface BarnEvent extends SyncFields {
  title: string
  type: EventType
  date: string
  time: string | null
  horseIds: string[]
  notes: string
  attended: boolean
  pinToTodayOn?: string | null
  /** False skips the barn-wide reminders. Missing means on. */
  remind?: boolean
}

export interface Completion extends SyncFields {
  taskId: string
  /** The day the chore belonged to, even if it was checked off late. */
  date: string
  /** Empty means the whole assigned set was checked off together. */
  horseIds: string[]
  titleSnapshot: string
  kindSnapshot: TaskKind
  horseNamesSnapshot: string[]
  waterFilled: boolean
  stallsCleaned: boolean
  /** Set when someone marked Water checked on a feeding. Absent on older rows. */
  waterChecked?: boolean
  chips: string[]
  note: string
  doseLogged: boolean
  /** given, not_given, or skipped. Missing on older check-offs. */
  result?: string | null
  doseSnapshot: string | null
  medDay: number | null
  medTotal: number | null
  personId: string | null
  personNameSnapshot: string | null
  /** Horse names attached to a horse-specific note chip. */
  chipHorses?: { label: string; horseNames: string[] }[]
  photoDataUrl?: string | null
  photoPath?: string | null
}

export interface NoteChip extends SyncFields {
  label: string
  sort: number
  /** Horse-specific chips ask which horse on an all-horses task. */
  scope?: 'horse' | 'barn'
}

export interface Settings {
  id: 'app'
  onboarded: boolean
  barnName: string
  ownerName: string
  ownerPersonId: string | null
  schemaVersion: 1
  deviceId: string
  createdAt: string
  updatedAt: string
  /** Set once this phone is signed into a shared barn. */
  barnId?: string | null
  userId?: string | null
  role?: 'owner' | 'helper' | 'sitter' | null
  /** True only when this login was made a co-owner. Missing means no. */
  coOwner?: boolean | null
  userEmail?: string | null
  lastSyncAt?: string | null
  /** IANA zone captured from this phone. Empty until the first signed-in open. */
  timezone?: string | null
  /** Owner switch. Missing means the feeding check-off still asks. */
  askWaterChecked?: boolean | null
  /** Owner switch for the Need round bale button on Today. Missing means off. */
  roundBaleButton?: boolean | null
  /** The owner's own field names for the Need round bale sheet. Up to 4. Missing means none. */
  roundBaleFields?: RoundBaleField[] | null
}

/** A field the owner names for the Need round bale sheet. Two or more choices make it a pick list. No choices means typing. */
export interface RoundBaleField {
  label: string
  choices: string[]
}

export interface Notice {
  id: string
  barnId: string | null
  kind: 'done' | 'all_done' | 'who_fed'
  body: string
  taskId: string | null
  createdAt: string
  read: boolean
}

export interface SitterLink {
  id: string
  name: string
  token: string
  expiresAt: string
  revokedAt: string | null
  days: number
  createdAt: string
}

export interface LocalInvite {
  id: string
  code: string
  expiresAt: string
  createdAt: string
  revokedAt?: string | null
}

export interface AlertMark {
  id: string
  sent: number
  lastAt: string
}

export type EntityName =
  | 'horses'
  | 'people'
  | 'tasks'
  | 'events'
  | 'completions'
  | 'chips'
  | 'assignments'
  | 'feedLines'
  | 'animalFeedings'
  | 'animalGear'
  | 'mealItems'
  | 'journalNotes'
  | 'pastures'
  | 'projects'
  | 'projectSignups'
  | 'lowFeedReports'
  | 'lowFeedClears'
  | 'waterResolves'
  | 'settings'

export interface OutboxEntry {
  id: string
  entity: EntityName
  entityId: string
  op: 'upsert' | 'delete'
  payload: unknown
  createdAt: string
}

export interface Snapshot {
  settings: Settings
  horses: Horse[]
  people: Person[]
  tasks: Task[]
  events: BarnEvent[]
  completions: Completion[]
  chips: NoteChip[]
  /** Missing on older snapshots. */
  assignments?: TaskAssignment[]
  members?: BarnMember[]
  feedLines?: FeedLine[]
  animalFeedings?: AnimalFeeding[]
  rides?: Ride[]
  animalGear?: AnimalGear[]
  mealItems?: MealItem[]
  journalNotes?: JournalNote[]
  pastures?: Pasture[]
  projects?: Project[]
  projectSignups?: ProjectSignup[]
}

/** A named place animals live or graze, like "Front field". Soft-deleted, never erased. */
export interface Pasture extends SyncFields {
  name: string
  sort: number
}

/** A volunteer job, separate from daily chores. Helpers sign up. */
export interface Project extends SyncFields {
  title: string
  details: string
  /** YYYY-MM-DD. Optional. */
  dueDate: string | null
  /** How many people are needed. */
  needed: number
  authorId: string | null
  authorName: string
  /** Set when someone marks it done. */
  doneAt: string | null
  doneById: string | null
  doneByName: string | null
  doneNote: string
}

/** One person's name on a project. Dropping off sets deletedAt. */
export interface ProjectSignup extends SyncFields {
  projectId: string
  userId: string | null
  personName: string
}

/** A saved note for one horse, or for one day on Today. horseId is empty for a day note. */
export interface JournalNote extends SyncFields {
  horseId: string | null
  noteDate: string
  body: string
  authorId: string | null
  authorName: string
  /** Storage paths in the private journal-photos bucket, up to JOURNAL_PHOTO_CAP. Missing on rows from before photos. */
  photos?: string[]
}

export interface AnimalGear extends SyncFields {
  horseId: string
  gearType: 'sheet' | 'blanket'
  name: string
  color: string
  whenToUse: string
  whereStored: string
}

export interface MealItem extends SyncFields {
  horseId: string
  taskId: string
  lineId: string | null
  name: string
  amount: string
  unit: string
  prep: string
}

/** Every animal that was added is kept. A barn has no size limit. */
export function animalsKept<T>(animals: T[]): T[] {
  return animals
}

export function animalCountLabel(count: number): string {
  return count === 1 ? '1 animal' : `${count} animals`
}

export const DEFAULT_CHIPS: { label: string; scope: 'horse' | 'barn' }[] = [
  { label: 'Limping', scope: 'horse' },
  { label: 'Low on feed', scope: 'barn' },
  { label: 'Ate slow', scope: 'horse' },
  { label: 'Need supplements', scope: 'horse' },
]

export const OLD_CHIP_LABELS = [
  'Ate well',
  'Left hay',
  'Picky eater',
  'Extra grain',
  'Slow eater',
  'Blankets on',
  'Blankets off',
  'Lame',
  'Called the vet',
  'All good',
]

export function chipScope(chip: NoteChip): 'horse' | 'barn' {
  if (chip.scope) return chip.scope
  if (chip.label === 'Limping' || chip.label === 'Ate slow' || chip.label === 'Need supplements') return 'horse'
  return 'barn'
}

export const HORSE_COLOR_HEX: Record<HorseColor, string> = {
  chestnut: '#8C4A2F',
  bay: '#5C3317',
  black: '#2A2422',
  gray: '#B7B1A8',
  palomino: '#E0B85A',
  buckskin: '#C6A15B',
  paint: '#8A8E93',
  white: '#F7F1E4',
}

export const EVENT_LABEL: Record<EventType, string> = {
  vet: 'Vet',
  farrier: 'Farrier',
  dentist: 'Dentist',
  show: 'Show',
  other: 'Other',
  chore: 'Chore / task',
}
