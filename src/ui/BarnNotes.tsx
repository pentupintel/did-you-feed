import { useEffect, useRef, useState } from 'react'
import { barnNotesCredit, BARN_NOTES_MAX, type BarnNotes as BarnNotesRow } from '../domain/barnNotes'
import { pullBarnNotes, readBarnNotes, saveBarnNotes } from '../data/barnNotes'

/** One paragraph for the whole barn. Collapsed to a few lines, expanded in place. */
export function BarnNotes({
  barnId,
  canWrite,
  editorName,
}: {
  barnId: string | null
  canWrite: boolean
  editorName: string
}) {
  const key = barnId || 'local'
  const [notes, setNotes] = useState<BarnNotesRow | null>(() => readBarnNotes(key))
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [overflows, setOverflows] = useState(false)
  const bodyRef = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    setNotes(readBarnNotes(key))
    setOpen(false)
    setEditing(false)
    if (!barnId) return
    let cancel = false
    void pullBarnNotes(barnId).then((next) => {
      if (!cancel) setNotes(next)
    })
    return () => {
      cancel = true
    }
  }, [barnId, key])

  useEffect(() => {
    const el = bodyRef.current
    if (!el || open || editing) return
    setOverflows(el.scrollHeight > el.clientHeight + 1)
  }, [notes?.body, open, editing])

  if (editing) {
    return (
      <section className="barn-notes clay editing" aria-label="Barn notes">
        <h2>Barn notes</h2>
        <textarea
          className="field barn-notes-box"
          rows={8}
          maxLength={BARN_NOTES_MAX}
          value={draft}
          autoFocus
          aria-label="Barn notes"
          onChange={(event) => setDraft(event.target.value.slice(0, BARN_NOTES_MAX))}
        />
        <div className="barn-notes-actions">
          <button
            type="button"
            className="btn-red"
            onClick={() => {
              void saveBarnNotes(key, draft, editorName).then((saved) => {
                setNotes(saved)
                setEditing(false)
                setOpen(true)
              })
            }}
          >
            Save
          </button>
          <button type="button" className="btn-clay" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      </section>
    )
  }

  if (!notes?.body) {
    if (!canWrite) return null
    return (
      <button type="button" className="barn-notes-add" onClick={() => { setDraft(''); setEditing(true) }}>
        Add barn notes
      </button>
    )
  }

  return (
    <section className="barn-notes clay" aria-label="Barn notes">
      <div className="barn-notes-head">
        <h2>Barn notes</h2>
        {canWrite ? (
          <button
            type="button"
            className="btn-quiet"
            onClick={() => {
              setDraft(notes.body)
              setEditing(true)
            }}
          >
            Edit
          </button>
        ) : null}
      </div>
      <p ref={bodyRef} className={open ? 'barn-notes-body' : 'barn-notes-body clamped'}>
        {notes.body}
      </p>
      {open || overflows ? (
        <button type="button" className="btn-quiet" onClick={() => setOpen((value) => !value)}>
          {open ? 'Show less' : 'Show more'}
        </button>
      ) : null}
      {notes.editedAt ? <p className="barn-notes-credit">{barnNotesCredit(notes.editedByName, notes.editedAt)}</p> : null}
    </section>
  )
}
