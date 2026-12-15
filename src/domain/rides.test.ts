import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  canEditRide,
  horseRides,
  defaultRiderId,
  rideDateAllowed,
  rideHorses,
  rideRiderChoices,
  rideRiderLabel,
  rideTypeLabel,
  ridesForHorses,
  ridesFromLog,
  ridesThisWeek,
  weekBounds,
} from './rides'
import type { BarnMember, Person, Ride } from './types'

const now = '2026-12-05T15:00:00.000Z'

function ride(partial: Partial<Ride> & Pick<Ride, 'id' | 'horseId' | 'riddenOn'>): Ride {
  return {
    barnId: 'barn',
    riderMemberId: 'member',
    rideType: 'trail',
    rideTypeOther: '',
    minutes: 30,
    createdBy: 'leah',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

describe('ride log', () => {
  const rides = [
    ride({ id: 'a', horseId: 'charlie', riddenOn: '2026-12-05', rideType: 'arena', minutes: 45 }),
    ride({ id: 'b', horseId: 'charlie', riddenOn: '2026-12-03', rideType: 'trail', minutes: 60 }),
    ride({ id: 'c', horseId: 'charlie', riddenOn: '2026-11-28', createdBy: 'sam' }),
    ride({ id: 'd', horseId: 'maple', riddenOn: '2026-12-05' }),
    ride({ id: 'gone', horseId: 'charlie', riddenOn: '2026-12-04', deletedAt: now }),
  ]

  it('counts this week, skips a removed ride, and names the type', () => {
    expect(weekBounds('2026-12-05')).toEqual({ start: '2026-11-29', end: '2026-12-05' })
    expect(ridesThisWeek(rides, 'charlie', '2026-12-05')).toBe(2)
    expect(horseRides(rides, 'charlie').map((item) => item.id)).toEqual(['a', 'b', 'c'])
    expect(rideTypeLabel({ rideType: 'barrels', rideTypeOther: '' })).toBe('Barrels')
    expect(rideTypeLabel({ rideType: 'other', rideTypeOther: '  bareback ' })).toBe('bareback')
    expect(rideDateAllowed('2026-12-05', '2026-12-05')).toBe(true)
    expect(rideDateAllowed('2026-12-04', '2026-12-05')).toBe(true)
    expect(rideDateAllowed('2026-12-06', '2026-12-05')).toBe(false)
  })

  it('lets the rider and an owner change a ride, and stops everyone else', () => {
    const row = ride({ id: 'a', horseId: 'charlie', riddenOn: '2026-12-05', createdBy: 'leah' })
    expect(canEditRide(row, 'leah', 'helper')).toBe(true)
    expect(canEditRide(row, 'sam', 'owner')).toBe(true)
    expect(canEditRide(row, 'sam', 'helper')).toBe(false)
    expect(canEditRide({ ...row, deletedAt: now }, 'leah', 'owner')).toBe(false)
  })

  it('defaults to the signed-in rider and keeps a typed name', () => {
    const members = [
      { id: 'susan', userId: 'susan-user', removedAt: null },
      { id: 'caroline', userId: 'caroline-user', removedAt: null },
    ]
    expect(defaultRiderId(members, 'caroline-user')).toBe('caroline')
    expect(defaultRiderId(members, 'missing')).toBe('')
    expect(rideRiderLabel({ riderMemberId: 'caroline', riderName: null }, 'Caroline')).toBe('Caroline')
    expect(rideRiderLabel({ riderMemberId: null, riderName: 'Aunt May' }, null)).toBe('Aunt May')
    const logged = ridesFromLog({
      horseIds: ['charlie'],
      barnId: 'barn',
      riderMemberId: null,
      riderName: ' Aunt May ',
      riddenOn: '2026-12-05',
      rideType: null,
      rideTypeOther: '',
      minutes: null,
      createdBy: 'leah',
      deviceId: 'phone',
      now,
    })
    expect(logged[0]?.riderMemberId).toBeNull()
    expect(logged[0]?.riderName).toBe('Aunt May')
    const people = [
      { id: 'p-janet', name: 'Janet', role: 'owner', deletedAt: null },
      { id: 'p-sam', name: 'Sam', role: 'helper', deletedAt: null },
      { id: 'p-gone', name: 'Gone', role: 'helper', deletedAt: now },
    ] as Person[]
    const barnMembers = [
      { id: 'm-janet', name: 'Janet', role: 'owner', userId: 'janet', removedAt: null },
      { id: 'm-leah', name: 'Leah', role: 'helper', userId: 'leah', removedAt: null },
      { id: 'm-old', name: 'Old', role: 'helper', userId: 'old', removedAt: now },
    ] as BarnMember[]
    // Build 115: Sam is a label name from the old Names list, so it is not a rider choice any more.
    const choices = rideRiderChoices(people, barnMembers, 'janet')
    expect(choices.map((row) => `${row.name}:${row.savesAs}`)).toEqual(['Janet:name', 'Leah:member'])
    const saved = ridesFromLog({
      horseIds: ['charlie'],
      barnId: 'barn',
      riderMemberId: null,
      riderName: 'Sam',
      riddenOn: '2026-12-05',
      rideType: 'trail',
      rideTypeOther: '',
      minutes: 30,
      createdBy: 'leah',
      deviceId: 'phone',
      now,
    })
    expect(saved[0]?.riderMemberId).toBeNull()
    expect(saved[0]?.riderName).toBe('Sam')
  })

  it('logs one ride per horse and keeps an edit on its horse', () => {
    const logged = ridesFromLog({
      horseIds: ['charlie', 'maple'],
      barnId: 'barn',
      riderMemberId: 'member',
      riddenOn: '2026-12-05',
      rideType: 'lesson',
      rideTypeOther: '',
      minutes: 30,
      createdBy: 'leah',
      deviceId: 'phone',
      now,
    })
    expect(logged.map((item) => item.horseId)).toEqual(['charlie', 'maple'])
    expect(new Set(logged.map((item) => item.id)).size).toBe(2)
    const edited = ridesFromLog({
      horseIds: ['charlie', 'maple'],
      barnId: 'barn',
      riderMemberId: 'member',
      riddenOn: '2026-12-04',
      rideType: null,
      rideTypeOther: '',
      minutes: null,
      createdBy: 'leah',
      deviceId: 'phone',
      now,
      existingId: 'a',
    })
    expect(edited).toHaveLength(1)
    expect(edited[0]?.id).toBe('a')
    expect(edited[0]?.horseId).toBe('charlie')
  })

  it('offers rides only for horses and hides them when the kind changes', () => {
    const animals = [
      { id: 'charlie', type: 'horse' as const, deletedAt: null, archived: false },
      { id: 'jasmin', type: 'dog' as const, deletedAt: null, archived: false },
      { id: 'hidden', type: 'horse' as const, deletedAt: null, archived: true },
    ]
    expect(rideHorses(animals).map((animal) => animal.id)).toEqual(['charlie'])
    expect(rideHorses([{ id: 'flock', type: 'chicken' as const, deletedAt: null }])).toEqual([])
    expect(rideHorses([])).toEqual([])
    const stored = [
      ride({ id: 'horse-ride', horseId: 'charlie', riddenOn: '2026-12-05' }),
      ride({ id: 'dog-ride', horseId: 'jasmin', riddenOn: '2026-12-05' }),
    ]
    expect(ridesForHorses(stored, animals).map((item) => item.id)).toEqual(['horse-ride'])
    expect(ridesForHorses(stored, [{ id: 'jasmin', type: 'horse', deletedAt: null }]).map((item) => item.id)).toEqual(['dog-ride'])
    expect(stored).toHaveLength(2)
    const horses = readFileSync(new URL('../screens/Horses.tsx', import.meta.url), 'utf8')
    const sheet = readFileSync(new URL('../ui/RideLog.tsx', import.meta.url), 'utf8')
    const today = readFileSync(new URL('../screens/Today.tsx', import.meta.url), 'utf8')
    const calendar = readFileSync(new URL('../screens/CalendarScreen.tsx', import.meta.url), 'utf8')
    expect(horses).toContain("kind === 'horse' ? <RidesSection")
    expect(sheet).toContain('rideHorses(')
    expect(today).toContain('rideHorses(snap.horses).length > 0')
    expect(calendar).toContain('ridesForHorses(')
  })

  it('shows rides on the horse, Today, and the calendar without a push', () => {
    const horses = readFileSync(new URL('../screens/Horses.tsx', import.meta.url), 'utf8')
    const sheet = readFileSync(new URL('../ui/RideLog.tsx', import.meta.url), 'utf8')
    const today = readFileSync(new URL('../screens/Today.tsx', import.meta.url), 'utf8')
    const calendar = readFileSync(new URL('../screens/CalendarScreen.tsx', import.meta.url), 'utf8')
    const sql = readFileSync(new URL('../../supabase/migrations/20261205220000_rides.sql', import.meta.url), 'utf8')
    expect(horses).toContain('RidesSection')
    expect(sheet).toContain('Log a ride')
    expect(today).toContain('Log a ride')
    expect(today).toContain('/icons/rider.png')
    expect(calendar).toContain('ride-mark')
    expect(today).not.toContain('V16')
    expect(calendar).toContain('M2.2 2.4V5.2a3.8 3.8 0 0 0 7.6 0V2.4')
    expect(calendar).not.toContain('V9')
    expect(calendar).toContain('Ride logged')
    expect(calendar).toContain('Rides')
    expect(sql).toContain('force row level security')
    expect(sql).toContain('barn_is_paused')
    expect(sql).toContain('revoke delete on table public.rides from authenticated')
    expect(sql).toContain('created_by = auth.uid()')
    expect(sql).not.toContain('grant select, insert, update, delete')
  })
})

describe('build 115 rider choices', () => {
  it('leaves out label names, but keeps the saved rider of an older ride', async () => {
    const { rideRiderChoicesFor } = await import('./rides')
    const people = [
      { id: 'p-janet', name: 'Janet', role: 'owner', deletedAt: null },
      { id: 'p-mike', name: 'Mike', role: 'helper', deletedAt: null },
    ] as Person[]
    const barnMembers = [
      { id: 'm-janet', name: 'Janet', role: 'owner', userId: 'janet', removedAt: null },
      { id: 'm-leah', name: 'Leah', role: 'helper', userId: 'leah', removedAt: null },
    ] as BarnMember[]
    expect(rideRiderChoicesFor(people, barnMembers, 'janet', null).map((row) => row.name)).toEqual(['Janet', 'Leah'])
    expect(rideRiderChoicesFor(people, barnMembers, 'janet', 'Mike').map((row) => row.name)).toEqual(['Janet', 'Leah', 'Mike'])
    expect(rideRiderChoicesFor(people, barnMembers, 'janet', 'Leah')).toHaveLength(2)
  })
})
