import { useState } from 'react'
import { animalsInPasture, livePastures, pastureCountLabel, planPastureAdd, planPastureRemove, planPastureRename, PASTURE_NAME_MAX } from '../domain/pastures'
import { newId } from '../data/db'
import type { Pasture } from '../domain/types'
import { useBarn } from '../state/BarnContext'
import { Sheet } from './chrome'

/** Barn setup > Pastures. Owner or co-owner adds, renames and removes. Removing never erases an animal. */
export function PastureSettings() {
  const { snap, savePasture } = useBarn()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState<Pasture | null>(null)
  const [removing, setRemoving] = useState<Pasture | null>(null)
  if (!snap) return null
  const pastures = snap.pastures ?? []
  const live = livePastures(pastures)
  const base = { role: snap.settings.role, coOwner: snap.settings.coOwner, now: new Date().toISOString(), deviceId: snap.settings.deviceId }

  function add() {
    const planned = planPastureAdd({ ...base, name, pastures, id: newId() })
    if ('error' in planned) {
      setError(planned.error)
      return
    }
    void savePasture(planned.row)
    setName('')
    setError('')
  }

  return (
    <>
      <h2 className="section-label">Pastures</h2>
      <p className="hint">Name the fields and paddocks your animals use. Then pick one on each animal's profile. Today and the animal list group by pasture.</p>
      {live.length === 0 ? <p className="hint">No pastures yet.</p> : null}
      <div className="stack">
        {live.map((row) => (
          <div key={row.id} className="clay pad pasture-row">
            <span>
              <strong>{row.name}</strong>
              <small>{pastureCountLabel(animalsInPasture(snap.horses, row.id).length)}</small>
            </span>
            <span className="pasture-actions">
              <button type="button" className="btn-clay slim" onClick={() => setRenaming(row)}>Rename</button>
              <button type="button" className="btn-quiet" onClick={() => setRemoving(row)}>Remove</button>
            </span>
          </div>
        ))}
      </div>
      <form
        className="pasture-add"
        onSubmit={(event) => {
          event.preventDefault()
          add()
        }}
      >
        <label className="field-wrap">
          <span>New pasture</span>
          <input
            className="field"
            value={name}
            maxLength={PASTURE_NAME_MAX}
            placeholder="Front field"
            autoComplete="off"
            onChange={(event) => {
              setName(event.target.value)
              setError('')
            }}
          />
        </label>
        {error ? <p className="hint warn">{error}</p> : null}
        <button type="submit" className="btn-red">Add pasture</button>
      </form>
      {renaming ? (
        <RenameSheet
          pasture={renaming}
          onClose={() => setRenaming(null)}
          onSave={(next) => {
            const planned = planPastureRename({ ...base, existing: renaming, name: next, pastures })
            if ('error' in planned) return planned.error
            void savePasture(planned.row)
            setRenaming(null)
            return null
          }}
        />
      ) : null}
      {removing ? (
        <Sheet title="Remove pasture" onClose={() => setRemoving(null)}>
          <p className="hint warn">
            Remove {removing.name}? {pastureCountLabel(animalsInPasture(snap.horses, removing.id).length)} in it will show under "No pasture". No animal is deleted.
          </p>
          <button
            type="button"
            className="btn-red"
            onClick={() => {
              const planned = planPastureRemove({ ...base, existing: removing })
              if ('error' in planned) return
              void savePasture(planned.row)
              setRemoving(null)
            }}
          >
            Remove {removing.name}
          </button>
        </Sheet>
      ) : null}
    </>
  )
}

function RenameSheet({ pasture, onClose, onSave }: { pasture: Pasture; onClose: () => void; onSave: (name: string) => string | null }) {
  const [value, setValue] = useState(pasture.name)
  const [error, setError] = useState('')
  return (
    <Sheet title="Rename pasture" onClose={onClose}>
      <form
        className="journal-form"
        onSubmit={(event) => {
          event.preventDefault()
          const next = onSave(value)
          if (next) setError(next)
        }}
      >
        <label className="field-wrap">
          <span>Pasture name</span>
          <input className="field" value={value} maxLength={PASTURE_NAME_MAX} autoComplete="off" onChange={(event) => setValue(event.target.value)} />
        </label>
        {error ? <p className="hint warn">{error}</p> : null}
        <button type="submit" className="btn-red">Save</button>
      </form>
    </Sheet>
  )
}
