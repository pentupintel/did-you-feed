import { useState } from 'react'
import { createPortal } from 'react-dom'
import { buildRoundBaleAnswers, ROUND_BALE_ANSWER_MAX, ROUND_BALE_TITLE, type RoundBaleAnswer } from '../domain/roundBale'
import type { RoundBaleField } from '../domain/types'
import { BackButton } from './chrome'
import { plainTextField } from './plainField'

/**
 * Shown when a barn has named its own round bale fields. Every field is optional.
 * A pick list is one tap per answer (tap it again to clear it). A plain field is typed.
 * Back sends nothing. Skip and send, or Send alert with everything empty, sends the plain alert.
 */
export function RoundBaleSheet({
  fields,
  onCancel,
  onSend,
}: {
  fields: RoundBaleField[]
  onCancel: () => void
  onSend: (answers: RoundBaleAnswer[]) => void
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const set = (label: string, value: string) => setValues((current) => ({ ...current, [label]: value }))
  return createPortal(
    <div className="low-feed-screen round-bale-sheet" role="dialog" aria-modal="true" aria-label={ROUND_BALE_TITLE}>
      <BackButton label="Back" onClick={onCancel} />
      <h1>{ROUND_BALE_TITLE}</h1>
      <p className="hint">Fill in what you know. Every field is optional, and you can skip them all.</p>
      {fields.map((field) =>
        field.choices.length > 0 ? (
          <div key={field.label} className="field-wrap" role="group" aria-label={field.label}>
            <span>{field.label}</span>
            <div className="chips">
              {field.choices.map((choice) => (
                <button
                  type="button"
                  key={choice}
                  className={values[field.label] === choice ? 'chip on' : 'chip'}
                  aria-pressed={values[field.label] === choice}
                  onClick={() => set(field.label, values[field.label] === choice ? '' : choice)}
                >
                  {choice}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <label key={field.label} className="field-wrap">
            <span>{field.label}</span>
            <input
              className="field"
              {...plainTextField}
              name={`round-bale-${field.label}`}
              maxLength={ROUND_BALE_ANSWER_MAX}
              value={values[field.label] ?? ''}
              onChange={(event) => set(field.label, event.target.value)}
            />
          </label>
        ),
      )}
      <button type="button" className="btn-red" onClick={() => onSend(buildRoundBaleAnswers(fields, values))}>
        Send alert
      </button>
      <button type="button" className="btn-quiet" onClick={() => onSend([])}>
        Skip and send
      </button>
    </div>,
    document.body,
  )
}
