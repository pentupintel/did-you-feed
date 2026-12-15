import { useState } from 'react'
import { gearControls, gearSaveError, gearSummary, planGearRemove, planGearWrite } from '../domain/careCard'
import type { AnimalGear } from '../domain/types'
import { BackButton } from './chrome'

/** Sheets and blankets. A confirmed add, edit, or remove is saved immediately. */
export function GearSection({
  gear,
  canEdit,
  horseId,
  deviceId,
  onSave,
}: {
  gear: AnimalGear[]
  canEdit: boolean
  horseId: string
  deviceId: string
  onSave: (row: AnimalGear) => void
}) {
  const controls = gearControls(canEdit)
  const live = gear.filter((row) => row.horseId === horseId && !row.deletedAt)
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const editing = live.find((row) => row.id === editingId) ?? null
  const removing = live.find((row) => row.id === removingId) ?? null

  function close() {
    setAdding(false)
    setEditingId(null)
    setRemovingId(null)
  }

  return (
    <section className="gear-section">
      <h2 className="section-label">Sheets & blankets</h2>
      {live.length === 0 && !adding ? <p className="hint">None saved yet.</p> : null}
      {live.map((item) => (
        <div key={item.id} className="clay pad gear-card">
          <p className="care-notes">{gearSummary(item)}</p>
          {controls.edit || controls.remove ? (
            <div className="gear-actions">
              {controls.edit ? (
                <button type="button" className="btn-clay" onClick={() => { setAdding(false); setRemovingId(null); setEditingId(item.id) }}>
                  Edit
                </button>
              ) : null}
              {controls.remove ? (
                <button type="button" className="btn-quiet" onClick={() => { setAdding(false); setEditingId(null); setRemovingId(item.id) }}>
                  Remove
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ))}
      {editing ? (
        <GearForm
          title="Edit"
          initial={editing}
          onBack={close}
          onSubmit={(draft) => {
            const planned = planGearWrite({ horseId, deviceId, now: new Date().toISOString(), existing: editing, draft })
            if ('error' in planned) return planned.error
            onSave(planned.row)
            close()
            return null
          }}
        />
      ) : null}
      {removing ? (
        <div className="gear-form">
          <BackButton label="Back" onClick={close} />
          <p className="hint warn">Remove {removing.name.trim() || 'this'}? It leaves this list.</p>
          <button
            type="button"
            className="btn-red"
            onClick={() => {
              onSave(planGearRemove(removing, new Date().toISOString()))
              close()
            }}
          >
            Remove
          </button>
        </div>
      ) : null}
      {adding ? (
        <GearForm
          title="Add a sheet or blanket"
          initial={null}
          onBack={close}
          onSubmit={(draft) => {
            const planned = planGearWrite({ horseId, deviceId, now: new Date().toISOString(), existing: null, draft })
            if ('error' in planned) return planned.error
            onSave(planned.row)
            close()
            return null
          }}
        />
      ) : controls.add ? (
        <button type="button" className="btn-clay" onClick={() => { setEditingId(null); setRemovingId(null); setAdding(true) }}>
          Add a sheet or blanket
        </button>
      ) : null}
    </section>
  )
}

function GearForm({
  title,
  initial,
  onBack,
  onSubmit,
}: {
  title: string
  initial: AnimalGear | null
  onBack: () => void
  onSubmit: (draft: { gearType: 'sheet' | 'blanket'; name: string; color: string; whenToUse: string; whereStored: string }) => string | null
}) {
  const [gearType, setGearType] = useState<'sheet' | 'blanket'>(initial?.gearType ?? 'blanket')
  const [name, setName] = useState(initial?.name ?? '')
  const [color, setColor] = useState(initial?.color ?? '')
  const [whenToUse, setWhenToUse] = useState(initial?.whenToUse ?? '')
  const [whereStored, setWhereStored] = useState(initial?.whereStored ?? '')
  const [error, setError] = useState('')

  return (
    <form
      className="gear-form"
      onSubmit={(event) => {
        event.preventDefault()
        const refused = gearSaveError(name)
        if (refused) {
          setError(refused)
          return
        }
        const next = onSubmit({ gearType, name, color, whenToUse, whereStored })
        if (next) setError(next)
      }}
    >
      <BackButton label="Back" onClick={onBack} />
      <p className="hint">{title}</p>
      <div className="chips">
        <button type="button" className={gearType === 'sheet' ? 'chip on' : 'chip'} onClick={() => setGearType('sheet')}>Sheet</button>
        <button type="button" className={gearType === 'blanket' ? 'chip on' : 'chip'} onClick={() => setGearType('blanket')}>Blanket</button>
      </div>
      <label className="field-wrap">
        <span>Name</span>
        <input className="field" value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="field-wrap">
        <span>Color</span>
        <input className="field" value={color} placeholder="Optional" onChange={(event) => setColor(event.target.value)} />
      </label>
      <label className="field-wrap">
        <span>When to use</span>
        <input className="field" value={whenToUse} placeholder="Optional" onChange={(event) => setWhenToUse(event.target.value)} />
      </label>
      <label className="field-wrap">
        <span>Where stored</span>
        <input className="field" value={whereStored} placeholder="Optional" onChange={(event) => setWhereStored(event.target.value)} />
      </label>
      {error ? <p className="hint warn">{error}</p> : null}
      <button type="submit" className="btn-red">Save</button>
    </form>
  )
}
