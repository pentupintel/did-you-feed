import { useEffect, useState } from 'react'
import { formatClock, formatLong, localDate } from '../domain/dates'
import {
  JOURNAL_PHOTO_CAP,
  canAddJournalNote,
  canAddJournalPhoto,
  canDeleteJournalNote,
  canEditJournalNote,
  notePhotos,
  notesForDay,
  notesForHorse,
  planJournalAdd,
  planJournalEdit,
  planJournalRemove,
} from '../domain/journalNotes'
import type { BarnRole } from '../domain/memberAccess'
import { completionActorName } from '../domain/ownerAccount'
import type { JournalNote } from '../domain/types'
import { journalPhotosOnline, prepareJournalPhoto, signedJournalPhoto, uploadJournalPhoto } from '../data/journalPhoto'
import { useBarn } from '../state/BarnContext'
import { useAuthSession } from '../state/useAuthSession'
import { PhotoViewer, Sheet } from './chrome'

/** Today's notes, or one horse's notes. A tap opens the whole list. */
export function JournalNotes({
  date,
  horseId = null,
  showDate = false,
}: {
  date?: string
  horseId?: string | null
  showDate?: boolean
}) {
  const { snap, canWrite, saveJournalNote } = useBarn()
  const session = useAuthSession()
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [newId, setNewId] = useState(() => crypto.randomUUID())
  if (!snap) return null
  const noteDate = date ?? localDate()
  const notes = horseId ? notesForHorse(snap.journalNotes ?? [], horseId) : notesForDay(snap.journalNotes ?? [], noteDate)
  const preview = notes.slice(0, 3)
  const canAdd = canAddJournalNote(canWrite)
  const barnId = snap.settings.barnId ?? null
  const authorName =
    completionActorName({
      members: snap.members ?? [],
      userId: session.userId,
      peopleName: snap.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
      settingsName: snap.settings.ownerName,
      username: session.username,
      sessionName: session.name,
    }) || 'Someone'

  function save(row: JournalNote) {
    void saveJournalNote(row)
  }

  return (
    <section className="journal-block">
      {notes.length === 0 ? null : (
      <button type="button" className="clay journal-open" onClick={() => setOpen(true)}>
        <strong>Notes</strong>
        {preview.length === 0 ? <span className="hint">No notes yet.</span> : null}
        {preview.map((note) => {
          const count = notePhotos(note).length
          return (
            <span key={note.id} className="journal-line">
              {showDate ? <small>{formatLong(note.noteDate)}</small> : null}
              <span>{note.body}</span>
              <small>
                {note.authorName} · {formatClock(note.createdAt)}
                {count > 0 ? ' · ' + count + (count === 1 ? ' photo' : ' photos') : ''}
              </small>
            </span>
          )
        })}
        {notes.length > preview.length ? <small>{notes.length} notes</small> : null}
      </button>
      )}
      {canAdd ? (
        <button type="button" className="btn-clay" onClick={() => setAdding(true)}>
          Add a note
        </button>
      ) : null}
      {open ? (
        <NoteList
          notes={notes}
          showDate={showDate}
          userId={session.userId}
          role={snap.settings.role}
          coOwner={snap.settings.coOwner}
          barnId={barnId}
          onSave={save}
          onClose={() => setOpen(false)}
        />
      ) : null}
      {adding ? (
        <Sheet title="Add a note" onClose={() => setAdding(false)}>
          <NoteForm
            barnId={barnId}
            noteId={newId}
            onSubmit={(body, photos) => {
              const planned = planJournalAdd({
                id: newId,
                horseId,
                noteDate,
                body,
                authorId: session.userId,
                authorName,
                deviceId: snap.settings.deviceId,
                now: new Date().toISOString(),
                canWrite,
                photos,
              })
              if ('error' in planned) return planned.error
              save(planned.row)
              setAdding(false)
              setNewId(crypto.randomUUID())
              return null
            }}
          />
        </Sheet>
      ) : null}
    </section>
  )
}

function NoteList({
  notes,
  showDate,
  userId,
  role,
  coOwner,
  barnId,
  onSave,
  onClose,
}: {
  notes: JournalNote[]
  showDate: boolean
  userId: string | null
  role: BarnRole
  coOwner?: boolean | null
  barnId: string | null
  onSave: (row: JournalNote) => void
  onClose: () => void
}) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const editing = notes.find((note) => note.id === editingId) ?? null
  const removing = notes.find((note) => note.id === removingId) ?? null
  const nested = Boolean(editing || removing)
  return (
    <Sheet
      title={editing ? 'Edit note' : removing ? 'Remove note' : 'Notes'}
      onClose={() => {
        if (nested) {
          setEditingId(null)
          setRemovingId(null)
          return
        }
        onClose()
      }}
    >
      {editing ? (
        <NoteForm
          initial={editing.body}
          initialPhotos={notePhotos(editing)}
          barnId={barnId}
          noteId={editing.id}
          onSubmit={(body, photos) => {
            const planned = planJournalEdit({ existing: editing, body, userId, now: new Date().toISOString(), photos })
            if ('error' in planned) return planned.error
            onSave(planned.row)
            setEditingId(null)
            return null
          }}
        />
      ) : removing ? (
        <div className="journal-form">
          <p className="hint warn">Remove this note? It leaves the list.</p>
          <button
            type="button"
            className="btn-red"
            onClick={() => {
              const planned = planJournalRemove({
                existing: removing,
                userId,
                role,
                coOwner,
                now: new Date().toISOString(),
              })
              if ('error' in planned) return
              onSave(planned.row)
              setRemovingId(null)
            }}
          >
            Remove
          </button>
        </div>
      ) : notes.length === 0 ? (
        <p className="hint">No notes yet.</p>
      ) : (
    <div className="stack">
      {notes.map((note) => {
        const edit = canEditJournalNote({ authorId: note.authorId, userId })
        const remove = canDeleteJournalNote({ role, coOwner })
        const photos = notePhotos(note)
        return (
          <div key={note.id} className="clay pad">
            {showDate ? <p className="note-label">{formatLong(note.noteDate)}</p> : null}
            <p className="care-notes">{note.body}</p>
            {photos.length > 0 ? (
              <div className="note-shots">
                {photos.map((path) => (
                  <NoteShot key={path} path={path} />
                ))}
              </div>
            ) : null}
            <p className="hint">{note.authorName} · {formatClock(note.createdAt)}</p>
            {edit || remove ? (
              <div className="journal-actions">
                {edit ? (
                  <button type="button" className="btn-clay" onClick={() => setEditingId(note.id)}>
                    Edit
                  </button>
                ) : null}
                {remove ? (
                  <button type="button" className="btn-quiet" onClick={() => setRemovingId(note.id)}>
                    Remove
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
      )}
    </Sheet>
  )
}

function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M8.2 7.2 9.4 5.6A1.4 1.4 0 0 1 10.6 5h2.8a1.4 1.4 0 0 1 1.2.6l1.2 1.6H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9.2a2 2 0 0 1 2-2h2.2z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12.6" r="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  )
}

/** One note photo as a thumbnail. A tap opens it full size; Back closes it. */
function NoteShot({ path, dataUrl = null, onRemove }: { path: string | null; dataUrl?: string | null; onRemove?: () => void }) {
  const [shared, setShared] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!path || dataUrl) return
    let cancel = false
    void signedJournalPhoto(path).then((url) => {
      if (!cancel) setShared(url)
    })
    return () => {
      cancel = true
    }
  }, [path, dataUrl])
  const src = dataUrl || shared
  return (
    <div className="feed-shot note-shot">
      <button type="button" className="feed-shot-open" onClick={() => src && setOpen(true)} aria-label="View photo">
        {src ? <img src={src} alt="" /> : null}
      </button>
      {onRemove ? (
        <button type="button" className="feed-shot-x" onClick={onRemove} aria-label="Remove photo">
          ×
        </button>
      ) : null}
      {open && src ? <PhotoViewer src={src} onClose={() => setOpen(false)} /> : null}
    </div>
  )
}

type DraftPhoto = { id: string; path: string | null; dataUrl: string | null; blob: Blob | null }

function photoIdFromPath(path: string): string {
  const last = path.split('/').pop() ?? path
  return last.replace(/\.jpg$/, '')
}

function NoteForm({
  initial = '',
  initialPhotos = [],
  barnId,
  noteId,
  onSubmit,
}: {
  initial?: string
  initialPhotos?: string[]
  barnId: string | null
  noteId: string
  onSubmit: (body: string, photos: string[]) => string | null
}) {
  const [body, setBody] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [photos, setPhotos] = useState<DraftPhoto[]>(() =>
    initialPhotos.map((path) => ({ id: photoIdFromPath(path), path, dataUrl: null, blob: null })),
  )

  function pick(file: File | undefined) {
    if (!file || !canAddJournalPhoto(photos.length)) return
    const reader = new FileReader()
    reader.onload = () => {
      setBusy(true)
      void prepareJournalPhoto(String(reader.result))
        .then((made) => {
          setPhotos((list) =>
            canAddJournalPhoto(list.length) ? [...list, { id: crypto.randomUUID(), path: null, dataUrl: made.dataUrl, blob: made.blob }] : list,
          )
          setError('')
        })
        .catch(() => setError('That photo could not be read. Try a different one.'))
        .finally(() => setBusy(false))
    }
    reader.readAsDataURL(file)
  }

  async function submit() {
    if (!body.trim()) {
      setError('Write the note before saving.')
      return
    }
    const pending = photos.filter((photo) => !photo.path)
    if (pending.length > 0 && !barnId) {
      setError('Sign in before adding a photo.')
      return
    }
    setBusy(true)
    const done: DraftPhoto[] = []
    for (const photo of photos) {
      if (photo.path || !photo.blob) {
        done.push(photo)
        continue
      }
      const stored = await uploadJournalPhoto(barnId!, noteId, photo.id, photo.blob)
      if ('error' in stored) {
        setPhotos([...done, ...photos.slice(done.length)])
        setError(stored.error)
        setBusy(false)
        return
      }
      done.push({ ...photo, path: stored.path })
    }
    setPhotos(done)
    setBusy(false)
    const next = onSubmit(body, done.map((photo) => photo.path!).filter(Boolean))
    if (next) setError(next)
  }

  return (
    <form
      className="journal-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) void submit()
      }}
    >
      <label className="field-wrap">
        <span>Note</span>
        <textarea className="field" rows={4} value={body} onChange={(event) => setBody(event.target.value)} />
      </label>
      {journalPhotosOnline() || photos.length > 0 ? (
      <div className="note-photo-pick">
        <span className="note-photo-label">Photos <small>up to {JOURNAL_PHOTO_CAP}</small></span>
        <div className="note-shots">
          {photos.map((photo) => (
            <NoteShot
              key={photo.id}
              path={photo.path}
              dataUrl={photo.dataUrl}
              onRemove={busy ? undefined : () => setPhotos((list) => list.filter((row) => row.id !== photo.id))}
            />
          ))}
          {canAddJournalPhoto(photos.length) ? (
            <div className="feed-shot">
              <label className="feed-shot-add">
                <CameraIcon />
                <input
                  type="file"
                  accept="image/*"
                  aria-label="Add a photo"
                  disabled={busy}
                  onChange={(event) => {
                    pick(event.target.files?.[0])
                    event.target.value = ''
                  }}
                />
              </label>
            </div>
          ) : null}
        </div>
      </div>
      ) : null}
      {error ? <p className="hint warn">{error}</p> : null}
      <button type="submit" className="btn-red" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </form>
  )
}
