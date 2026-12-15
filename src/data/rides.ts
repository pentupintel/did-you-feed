import { careRefusalCopy } from '../domain/careRefusal'
import type { Ride, RideType } from '../domain/types'
import { classifyEmptyWrite } from './emptyWrite'
import { loadSnapshot, putRide } from './db'
import { supabase } from './supabase'

function asType(value: unknown): RideType | null {
  if (value === 'arena' || value === 'trail' || value === 'lesson' || value === 'barrels' || value === 'other') return value
  return null
}

function fromRemote(row: Record<string, unknown>, deviceId: string): Ride {
  return {
    id: String(row.id),
    barnId: String(row.barn_id),
    horseId: String(row.horse_id),
    riderMemberId: row.rider_member_id ? String(row.rider_member_id) : null,
    riderName: row.rider_name ? String(row.rider_name) : null,
    riddenOn: String(row.ridden_on).slice(0, 10),
    rideType: asType(row.ride_type),
    rideTypeOther: row.ride_type_other ? String(row.ride_type_other) : '',
    minutes: row.minutes == null ? null : Number(row.minutes),
    createdBy: String(row.created_by),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    syncStatus: 'synced',
    deviceId,
  }
}

async function pushRide(row: Ride): Promise<void> {
  if (!supabase) return
  const saved = await supabase.from('rides').upsert({
    id: row.id,
    barn_id: row.barnId,
    horse_id: row.horseId,
    rider_member_id: row.riderMemberId,
    rider_name: row.riderName?.trim() || null,
    ridden_on: row.riddenOn,
    ride_type: row.rideType,
    ride_type_other: row.rideTypeOther || null,
    minutes: row.minutes,
    created_by: row.createdBy,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    deleted_at: row.deletedAt,
  }).select('id')
  if (saved.error) {
    const refusal = careRefusalCopy(saved.error)
    if (refusal && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dyf-toast', { detail: { message: refusal, ms: 5000 } }))
      return
    }
    if (!/rides|schema cache|does not exist|could not find/i.test(saved.error.message ?? '')) {
      console.error('Could not save the ride', saved.error.message)
    }
    return
  }
  if (!Array.isArray(saved.data) || saved.data.length > 0) return
  const decision = await classifyEmptyWrite('rides', row.id, row.updatedAt)
  if (decision === 'adopt') {
    const looked = await supabase.from('rides').select('*').eq('id', row.id).maybeSingle()
    if (looked.error || !looked.data) return
    const snap = await loadSnapshot()
    await putRide(fromRemote(looked.data as Record<string, unknown>, snap.settings.deviceId))
    return
  }
  if (decision === 'deny') {
    const refusal = careRefusalCopy({ message: 'The barn did not keep that change', code: '42501' })
    if (refusal && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dyf-toast', { detail: { message: refusal, ms: 5000 } }))
    }
  }
}

export async function saveRide(row: Ride): Promise<void> {
  await putRide(row)
  await pushRide(row)
}

export async function pullRides(barnId: string): Promise<boolean> {
  if (!supabase) return false
  const { data, error } = await supabase.from('rides').select('*').eq('barn_id', barnId)
  if (error) return false
  const snap = await loadSnapshot()
  const deviceId = snap.settings.deviceId
  let changed = false
  for (const raw of data ?? []) {
    const remote = fromRemote(raw as Record<string, unknown>, deviceId)
    const local = (snap.rides ?? []).find((ride) => ride.id === remote.id)
    if (local && local.updatedAt > remote.updatedAt) continue
    if (local && local.updatedAt === remote.updatedAt && local.deletedAt === remote.deletedAt) continue
    await putRide(remote)
    changed = true
  }
  return changed
}
