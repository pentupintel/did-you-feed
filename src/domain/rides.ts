import { addDays, parseDate } from './dates'
import { assignablePeople } from './assign'
import type { BarnRole } from './memberAccess'
import type { AnimalType, BarnMember, Person, Ride, RideType } from './types'

export const RIDE_TYPES: { id: RideType; label: string }[] = [
  { id: 'arena', label: 'Arena' },
  { id: 'trail', label: 'Trail' },
  { id: 'lesson', label: 'Lesson' },
  { id: 'barrels', label: 'Barrels' },
]
export const RIDE_MINUTE_CHIPS = [15, 30, 45, 60] as const

export function rideTypeLabel(ride: { rideType: RideType | null; rideTypeOther: string }): string {
  if (ride.rideType === 'other') return ride.rideTypeOther.trim() || 'Other'
  const named = RIDE_TYPES.find((item) => item.id === ride.rideType)
  return named?.label ?? ''
}

export function rideMinutesLabel(minutes: number | null): string {
  if (minutes == null || minutes <= 0) return ''
  return `${minutes} min`
}

/** Sunday through Saturday, matching the calendar. */
export function weekBounds(today: string): { start: string; end: string } {
  const start = addDays(today, -parseDate(today).getDay())
  return { start, end: addDays(start, 6) }
}

export function liveRides(rides: Ride[]): Ride[] {
  return rides.filter((ride) => !ride.deletedAt)
}

type RideAnimal = { id?: string; type?: AnimalType | null; deletedAt?: string | null; archived?: boolean }

/** Horses can be ridden. Pigs, chickens, goats, dogs, cats, and other kinds cannot. */
export function isRideHorse(animal: RideAnimal | null | undefined): boolean {
  if (!animal || animal.deletedAt) return false
  return (animal.type ?? 'horse') === 'horse'
}

/** Active horses for a new ride. Hidden animals stay out of the picker. */
export function rideHorses<T extends RideAnimal>(animals: T[]): T[] {
  return animals.filter((animal) => isRideHorse(animal) && !animal.archived)
}

/** Ride rows whose animal is still a horse. Other kinds stay stored and stay hidden. */
export function ridesForHorses(rides: Ride[], animals: RideAnimal[]): Ride[] {
  const ids = new Set(animals.filter((animal) => animal.id && isRideHorse(animal)).map((animal) => animal.id as string))
  return liveRides(rides).filter((ride) => ids.has(ride.horseId))
}

export function ridesOnDate(rides: Ride[], date: string): Ride[] {
  return liveRides(rides)
    .filter((ride) => ride.riddenOn === date)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export function horseRides(rides: Ride[], horseId: string): Ride[] {
  return liveRides(rides)
    .filter((ride) => ride.horseId === horseId)
    .sort((a, b) => b.riddenOn.localeCompare(a.riddenOn) || b.createdAt.localeCompare(a.createdAt))
}

export function ridesThisWeek(rides: Ride[], horseId: string, today: string): number {
  const { start, end } = weekBounds(today)
  return horseRides(rides, horseId).filter((ride) => ride.riddenOn >= start && ride.riddenOn <= end).length
}

export function rideDateAllowed(date: string, today: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today
}

export function canEditRide(
  ride: { createdBy: string; deletedAt: string | null },
  userId: string | null,
  role: BarnRole,
): boolean {
  if (ride.deletedAt) return false
  if (role === 'owner') return true
  return Boolean(userId && ride.createdBy === userId)
}

/** The name on the ride list: a typed name, or the member's display name. */
export function rideRiderLabel(
  ride: { riderMemberId: string | null; riderName?: string | null },
  memberName: string | null,
): string {
  const typed = ride.riderName?.trim() ?? ''
  if (!ride.riderMemberId && typed) return typed
  return memberName?.trim() || typed || 'Someone'
}

/**
 * Who rode: name labels and logins, one chip per name.
 * A people row is saved as the ride's name, because it is not a member id.
 */
export function rideRiderChoices(
  people: Person[],
  members: BarnMember[],
  ownerUserId: string | null = null,
): { id: string; name: string; savesAs: 'member' | 'name' }[] {
  const personIds = new Set(people.filter((person) => !person.deletedAt).map((person) => person.id))
  return assignablePeople(people, members, ownerUserId).map((row) => ({
    id: row.id,
    name: row.name,
    savesAs: personIds.has(row.id) ? 'name' : 'member',
  }))
}

/**
 * The Who rode chips. Same as rideRiderChoices, plus the ride's saved rider when that is an older
 * label name, so the chip stays selected while editing and the rider stays visible.
 */
export function rideRiderChoicesFor(
  people: Person[],
  members: BarnMember[],
  ownerUserId: string | null | undefined,
  savedName: string | null | undefined,
): { id: string; name: string; savesAs: 'member' | 'name' }[] {
  const list = rideRiderChoices(people, members, ownerUserId ?? null)
  const name = savedName?.trim() ?? ''
  if (!name || list.some((choice) => choice.name.toLowerCase() === name.toLowerCase())) return list
  const label = people.find((person) => person.name.trim().toLowerCase() === name.toLowerCase())
  return [...list, { id: label?.id ?? 'saved:' + name.toLowerCase(), name, savesAs: 'name' as const }].sort((a, b) =>
    a.name.localeCompare(b.name),
  )
}

/** Signed-in member, never the first name in the list. */
export function defaultRiderId(members: { id: string; userId?: string | null; removedAt?: string | null }[], userId: string | null): string {
  if (!userId) return ''
  return members.find((member) => !member.removedAt && member.userId === userId)?.id ?? ''
}

/** One row per chosen horse. The horse on an edit stays a single ride. */
export function ridesFromLog(input: {
  horseIds: string[]
  barnId: string
  riderMemberId: string | null
  riderName?: string | null
  riddenOn: string
  rideType: RideType | null
  rideTypeOther: string
  minutes: number | null
  note?: string | null
  createdBy: string
  deviceId: string
  now: string
  existingId?: string | null
}): Ride[] {
  const ids = input.existingId ? input.horseIds.slice(0, 1) : input.horseIds
  const named = input.riderName?.trim() || null
  return ids.map((horseId) => ({
    id: input.existingId || crypto.randomUUID(),
    barnId: input.barnId,
    horseId,
    riderMemberId: input.riderMemberId,
    riderName: input.riderMemberId ? null : named,
    riddenOn: input.riddenOn,
    rideType: input.rideType,
    rideTypeOther: input.rideType === 'other' ? input.rideTypeOther.trim() : '',
    minutes: input.minutes != null && input.minutes > 0 ? Math.round(input.minutes) : null,
    note: input.note?.trim() || null,
    createdBy: input.createdBy,
    createdAt: input.now,
    updatedAt: input.now,
    deletedAt: null,
    syncStatus: 'local' as const,
    deviceId: input.deviceId,
  }))
}
