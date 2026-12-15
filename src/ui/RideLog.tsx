import { useState } from 'react'
import { formatShort, localDate } from '../domain/dates'
import {
  canEditRide,
  defaultRiderId,
  horseRides,
  isRideHorse,
  rideHorses,
  rideDateAllowed,
  rideMinutesLabel,
  rideRiderLabel,
  rideTypeLabel,
  rideRiderChoicesFor,
  ridesFromLog,
  ridesThisWeek,
  RIDE_MINUTE_CHIPS,
  RIDE_TYPES,
} from '../domain/rides'
import { canEditAnimalCare } from '../domain/memberAccess'
import { memberDisplayName, profileDisplayName } from '../domain/ownerAccount'
import type { Ride, RideType } from '../domain/types'
import { useBarn } from '../state/BarnContext'
import { useAuthSession } from '../state/useAuthSession'
import { BackButton, HorsePicker, Sheet } from './chrome'

function rideLine(ride: Ride, rider: string): string {
  const parts = [formatShort(ride.riddenOn), rider, rideTypeLabel(ride), rideMinutesLabel(ride.minutes)].filter(Boolean)
  return parts.join(' · ')
}

export function RidesSection({
  horseId,
  onLog,
  onEdit,
}: {
  horseId: string
  onLog: () => void
  onEdit: (rideId: string) => void
}) {
  const { snap, canWrite } = useBarn()
  const session = useAuthSession()
  if (!snap) return null
  const rides = horseRides(snap.rides ?? [], horseId)
  const today = localDate()
  const week = ridesThisWeek(snap.rides ?? [], horseId, today)
  const last = rides[0]
  const members = snap.members ?? []
  const display = profileDisplayName({
    peopleName: snap.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
    settingsName: snap.settings.ownerName,
    username: session.username,
  })
  const nameOf = (ride: Ride) => {
    const member = members.find((item) => item.id === ride.riderMemberId)
    const memberName = member
      ? memberDisplayName({
          memberName: member.name,
          role: member.role,
          peopleName: display,
          settingsName: display,
          username: session.username,
        })
      : null
    return rideRiderLabel(ride, memberName)
  }
  return (
    <section className="rides-block">
      {canWrite ? (
        <button type="button" className="btn-red" onClick={onLog}>
          Log a ride
        </button>
      ) : null}
      <h2 className="block-label">Rides</h2>
      {rides.length === 0 ? <p className="hint">No rides logged yet.</p> : null}
      {last ? <p className="ride-last">Last ride · {rideLine(last, nameOf(last))}</p> : null}
      <p className="ride-week">{week === 1 ? '1 ride this week' : `${week} rides this week`}</p>
      {rides.length > 0 ? (
        <ul className="plain ride-list">
          {rides.slice(0, 6).map((ride) => {
            const editable = canWrite && canEditRide(ride, session.userId, snap.settings.role)
            return (
              <li key={ride.id}>
                {editable ? (
                  <button type="button" className="ride-hit" onClick={() => onEdit(ride.id)}>
                    {rideLine(ride, nameOf(ride))}
                  </button>
                ) : (
                  <span>{rideLine(ride, nameOf(ride))}</span>
                )}
              </li>
            )
          })}
        </ul>
      ) : null}
    </section>
  )
}

export function RideSheet({
  horseId,
  rideId,
  date,
  onClose,
}: {
  horseId?: string
  rideId?: string
  date?: string
  onClose: () => void
}) {
  const { snap, canWrite, saveRide, removeRide } = useBarn()
  const session = useAuthSession()
  const today = localDate()
  const existing = (snap?.rides ?? []).find((ride) => ride.id === rideId && !ride.deletedAt) ?? null
  const horses = rideHorses(snap?.horses ?? [])
  const members = (snap?.members ?? []).filter((member) => !member.removedAt)
  const signedInRider = defaultRiderId(members, session.userId)
  const [picked, setPicked] = useState<string[]>(existing ? [existing.horseId] : horseId ? [horseId] : [])
  const [riddenOn, setRiddenOn] = useState(existing?.riddenOn ?? (date && date <= today ? date : today))
  const [riderId, setRiderId] = useState(existing?.riderMemberId || signedInRider)
  const [otherRider, setOtherRider] = useState(() => {
    const typed = existing?.riderName?.trim() ?? ''
    if (!typed || existing?.riderMemberId) return false
    return !(snap?.people ?? []).some((person) => !person.deletedAt && person.name.trim().toLowerCase() === typed.toLowerCase())
  })
  const [riderText, setRiderText] = useState(existing?.riderName ?? '')
  const [note, setNote] = useState(existing?.note ?? '')
  const [rideType, setRideType] = useState<RideType | null>(existing?.rideType ?? null)
  const [other, setOther] = useState(existing?.rideTypeOther ?? '')
  const [minutes, setMinutes] = useState(existing?.minutes ? String(existing.minutes) : '')
  const [error, setError] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)
  if (!snap) return null
  const barn = snap
  const subjectId = existing?.horseId ?? horseId
  const subject = subjectId ? (barn.horses ?? []).find((horse) => horse.id === subjectId) : null
  if (subjectId && !isRideHorse(subject)) return null
  if (!subjectId && horses.length === 0) return null
  const lockedHorse = Boolean(existing || horseId)
  const riderChoices = rideRiderChoicesFor(
    barn.people ?? [],
    barn.members ?? [],
    barn.settings.userId,
    existing && !existing.riderMemberId ? (existing.riderName ?? null) : null,
  )
  const riderName = riderChoices.find((choice) => choice.savesAs === 'member' && choice.id === riderId)?.name

  async function save() {
    if (!canWrite) return
    if (!rideDateAllowed(riddenOn, today)) {
      setError('Pick today or a past day.')
      return
    }
    if (picked.length === 0) {
      setError('Pick a horse.')
      return
    }
    const typedRider = riderText.trim()
    const personRide = !otherRider && !riderId && Boolean(typedRider)
    if (otherRider ? !typedRider : personRide ? false : !riderId) {
      setError('Pick who rode.')
      return
    }
    const createdBy = existing?.createdBy || session.userId || barn.settings.userId || ''
    if (!createdBy) {
      setError('Sign in to log a ride.')
      return
    }
    const parsed = minutes.trim() ? Number(minutes) : null
    if (parsed != null && (!Number.isFinite(parsed) || parsed <= 0)) {
      setError('Minutes should be a number.')
      return
    }
    const rows = ridesFromLog({
      horseIds: picked,
      barnId: barn.settings.barnId || 'local',
      riderMemberId: otherRider || personRide ? null : riderId,
      riderName: otherRider || personRide ? typedRider : null,
      riddenOn,
      rideType,
      rideTypeOther: other,
      minutes: parsed,
      note,
      createdBy,
      deviceId: barn.settings.deviceId,
      now: existing?.createdAt ?? new Date().toISOString(),
      existingId: existing?.id,
    })
    for (const row of rows) {
      await saveRide({ ...row, createdAt: existing?.createdAt ?? row.createdAt, updatedAt: new Date().toISOString() })
    }
    window.dispatchEvent(new CustomEvent('dyf-toast', { detail: { message: 'Ride saved.', ms: 4000 } }))
    onClose()
  }

  return (
    <Sheet
      title={existing ? 'Edit ride' : 'Log a ride'}
      onClose={onClose}
      footer={
        <div className="ride-actions">
          <button type="button" className="btn-red" disabled={!canWrite} onClick={() => void save()}>
            Save
          </button>
          {existing && canEditAnimalCare(barn.settings.role, barn.settings.coOwner) ? (
            confirmRemove ? (
              <>
                <BackButton label="Back" onClick={() => setConfirmRemove(false)} />
                <button type="button" className="btn-quiet" onClick={() => void removeRide(existing.id).then(onClose)}>
                  Delete this ride
                </button>
              </>
            ) : (
              <button type="button" className="btn-quiet" onClick={() => setConfirmRemove(true)}>
                Delete
              </button>
            )
          ) : null}
        </div>
      }
    >
      {lockedHorse ? (
        <p className="hint">{(barn.horses ?? []).find((horse) => horse.id === picked[0])?.name ?? 'Horse'}</p>
      ) : (
        <HorsePicker horses={horses} selected={picked} onChange={setPicked} />
      )}
      <label className="field-wrap">
        <span>Date</span>
        <input className="field" type="date" max={today} value={riddenOn} onChange={(event) => setRiddenOn(event.target.value)} />
      </label>
      <p className="note-label">Who rode</p>
      <div className="chips">
        {riderChoices.map((choice) => {
          const on =
            !otherRider &&
            (choice.savesAs === 'member'
              ? riderId === choice.id
              : !riderId && riderText.trim().toLowerCase() === choice.name.toLowerCase())
          return (
            <button
              type="button"
              key={`${choice.savesAs}:${choice.id}`}
              className={on ? 'chip on' : 'chip'}
              onClick={() => {
                setOtherRider(false)
                if (choice.savesAs === 'member') {
                  setRiderId(choice.id)
                  setRiderText('')
                } else {
                  setRiderId('')
                  setRiderText(choice.name)
                }
              }}
            >
              {choice.savesAs === 'member'
                ? memberDisplayName({
                    memberName: choice.name,
                    role: (barn.members ?? []).find((member) => member.id === choice.id)?.role,
                    peopleName: profileDisplayName({
                      peopleName: barn.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
                      settingsName: barn.settings.ownerName,
                      username: session.username,
                    }),
                    settingsName: barn.settings.ownerName,
                    username: session.username,
                  })
                : choice.name}
            </button>
          )
        })}
        <button type="button" className={otherRider ? 'chip on' : 'chip'} onClick={() => setOtherRider(true)}>
          Add rider name
        </button>
      </div>
      {otherRider ? (
        <input
          className="field"
          value={riderText}
          placeholder="Who rode"
          onChange={(event) => setRiderText(event.target.value)}
        />
      ) : null}
      {!otherRider && riderName ? null : otherRider ? null : <p className="hint">Pick who rode.</p>}
      <p className="note-label">Type</p>
      <div className="chips">
        {RIDE_TYPES.map((item) => (
          <button
            type="button"
            key={item.id}
            className={rideType === item.id ? 'chip on' : 'chip'}
            onClick={() => setRideType(rideType === item.id ? null : item.id)}
          >
            {item.label}
          </button>
        ))}
        <button type="button" className={rideType === 'other' ? 'chip on' : 'chip'} onClick={() => setRideType(rideType === 'other' ? null : 'other')}>
          Other
        </button>
      </div>
      {rideType === 'other' ? (
        <input className="field" value={other} placeholder="Other activity" onChange={(event) => setOther(event.target.value)} />
      ) : null}
      <label className="field-wrap">
        <span>Note</span>
        <textarea className="field care-notes" rows={2} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional" />
      </label>
      <p className="note-label">How long</p>
      <div className="chips">
        {RIDE_MINUTE_CHIPS.map((value) => (
          <button
            type="button"
            key={value}
            className={minutes === String(value) ? 'chip on' : 'chip'}
            onClick={() => setMinutes(minutes === String(value) ? '' : String(value))}
          >
            {value}
          </button>
        ))}
      </div>
      <label className="field-wrap">
        <span>Minutes</span>
        <input
          className="field"
          inputMode="numeric"
          value={minutes}
          placeholder="Optional"
          onChange={(event) => setMinutes(event.target.value.replace(/[^\d]/g, '').slice(0, 3))}
        />
      </label>
      {error ? <p className="hint warn">{error}</p> : null}
    </Sheet>
  )
}
