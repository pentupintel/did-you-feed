import { useState } from 'react'
import { planRoundBaleFieldAdd, planRoundBaleFieldRemove, ROUND_BALE_LABEL_MAX, ROUND_BALE_MAX_FIELDS } from '../domain/roundBale'
import type { RoundBaleField } from '../domain/types'
import { plainTextField } from './plainField'

/**
 * Barn settings, under the Need round bale switch. The owner names up to 4 fields for the sheet.
 * A field is plain typing, or a pick list when the owner types its choices. All optional.
 */
export function RoundBaleFields({ fields, onChange }: { fields: RoundBaleField[]; onChange: (next: RoundBaleField[]) => void }) {
  const [name, setName] = useState('')
  const [pickList, setPickList] = useState(false)
  const [choices, setChoices] = useState('')
  const [error, setError] = useState('')

  function add() {
    const planned = planRoundBaleFieldAdd(fields, name, pickList ? choices : '')
    if ('error' in planned) {
      setError(planned.error)
      return
    }
    if (pickList && !choices.trim()) {
      setError('A pick list needs at least 2 choices. Separate them with commas.')
      return
    }
    onChange(planned.fields)
    setName('')
    setChoices('')
    setPickList(false)
    setError('')
  }

  return (
    <section className="clay pad round-bale-fields">
      <h2 className="section-label">Round bale fields</h2>
      <p className="hint">
        Optional. Add up to {ROUND_BALE_MAX_FIELDS} fields you name yourself, like “Which field?” or “How many”. People see them when they tap Need round bale, and can skip them. With none, the button just sends the alert.
      </p>
      {fields.length === 0 ? <p className="hint">No fields yet.</p> : null}
      <div className="stack">
        {fields.map((field) => (
          <div key={field.label} className="chip-row clay round-bale-field-row">
            <span className="round-bale-field-copy">
              <strong className="round-bale-field-name">{field.label}</strong>
              <small>{field.choices.length > 0 ? `Pick one: ${field.choices.join(', ')}` : 'Type in'}</small>
            </span>
            <button type="button" className="btn-quiet" aria-label={`Remove ${field.label}`} onClick={() => onChange(planRoundBaleFieldRemove(fields, field.label))}>
              Remove
            </button>
          </div>
        ))}
      </div>
      {fields.length < ROUND_BALE_MAX_FIELDS ? (
        <form
          className="round-bale-add"
          onSubmit={(event) => {
            event.preventDefault()
            add()
          }}
        >
          <label className="field-wrap">
            <span>Field name</span>
            <input
              className="field"
              {...plainTextField}
              name="round-bale-field"
              maxLength={ROUND_BALE_LABEL_MAX}
              placeholder="Which field?"
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                setError('')
              }}
            />
          </label>
          <div className="chips" role="group" aria-label="How people answer">
            <button type="button" className={pickList ? 'chip' : 'chip on'} aria-pressed={!pickList} onClick={() => setPickList(false)}>
              Type in
            </button>
            <button type="button" className={pickList ? 'chip on' : 'chip'} aria-pressed={pickList} onClick={() => setPickList(true)}>
              Pick from a list
            </button>
          </div>
          {pickList ? (
            <label className="field-wrap">
              <span>Choices, separated by commas</span>
              <input
                className="field"
                {...plainTextField}
                name="round-bale-choices"
                placeholder="Front field, Back field"
                value={choices}
                onChange={(event) => {
                  setChoices(event.target.value)
                  setError('')
                }}
              />
            </label>
          ) : null}
          {error ? <p className="hint warn">{error}</p> : null}
          <button type="submit" className="btn-clay">Add a field</button>
        </form>
      ) : (
        <p className="hint">That is all {ROUND_BALE_MAX_FIELDS} fields. Remove one to add a different one.</p>
      )}
    </section>
  )
}
