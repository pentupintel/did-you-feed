// TODO: Delete the #/sitter route after the last sitter link expires.
import { useEffect, useState } from 'react'
import { listSitterLinks, loadSnapshot } from '../data/db'
import { sitterLinkOpen, sitterNotePhotoUrl, uploadSitterNotePhoto } from '../data/notePhoto'
import { supabase } from '../data/supabase'
import { buildToday, horsePhrase } from '../domain/schedule'
import { formatClock, formatLong, localDate } from '../domain/dates'
import { horsesWithNotes, notesForDay, notesForHorse, sitterNoteFailure } from '../domain/journalNotes'
import type { JournalNote, Snapshot } from '../domain/types'
import { NotePhoto } from '../ui/NotePhoto'
import { JournalNotes } from '../ui/JournalNotes'
import { PhotoField, Sheet, Wordmark } from '../ui/chrome'
import { PausedBarn } from './PausedBarn'

type SitterTask = { id: string; title: string; time: string | null }
type SitterNote = { id: string; title: string; note: string; photoPath: string | null; photoUrl: string | null }
type SitterAnimal = { id: string; name: string }
type SitterJournal = {
  id: string
  horseId: string | null
  noteDate: string
  body: string
  authorName: string
  createdAt: string
}

export function SitterView({ token }: { token: string }) {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [name, setName] = useState('')
  const [message, setMessage] = useState('Opening the link…')
  const [localOnly, setLocalOnly] = useState(false)
  const [tasks, setTasks] = useState<SitterTask[]>([])
  const [notes, setNotes] = useState<SitterNote[]>([])
  const [animals, setAnimals] = useState<SitterAnimal[]>([])
  const [journal, setJournal] = useState<SitterJournal[]>([])
  const [notesReady, setNotesReady] = useState(true)
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    let cancel = false
    void (async () => {
      if (supabase) {
        const pausedCheck = await supabase.rpc('sitter_barn_paused', { p_token: token })
        if (!cancel && !pausedCheck.error && pausedCheck.data === true) {
          setPaused(true)
          return
        }
        const { data, error } = await supabase.rpc('sitter_open', { p_token: token })
        if (!cancel && data && !error) {
          const payload = data as {
            sitterName?: string
            barnName?: string
            expiresAt?: string
            tasks?: { id?: string; title?: string; time?: string | null; deleted_at?: string | null }[]
            animals?: { id?: string; name?: string; deleted_at?: string | null }[]
            completions?: { id?: string; title_snapshot?: string; note?: string; photo_path?: string | null; deleted_at?: string | null }[]
          }
          if (payload.expiresAt && !sitterLinkOpen({ revokedAt: null, expiresAt: payload.expiresAt }, new Date().toISOString())) {
            setMessage('This sitter link is not active. It may have expired or been turned off.')
            return
          }
          setName(payload.sitterName ?? 'Sitter')
          setMessage(`${payload.barnName ?? 'The barn'} · you are ${payload.sitterName ?? 'the sitter'}`)
          setLocalOnly(false)
          setTasks(
            (payload.tasks ?? [])
              .filter((task) => task.id && !task.deleted_at)
              .map((task) => ({ id: String(task.id), title: String(task.title ?? 'Task'), time: task.time ?? null })),
          )
          setAnimals(
            (payload.animals ?? [])
              .filter((animal) => animal.id && !animal.deleted_at)
              .map((animal) => ({ id: String(animal.id), name: String(animal.name ?? 'Animal') })),
          )
          const loaded = await loadSitterJournal(token)
          if (!cancel) {
            setJournal(loaded.notes)
            setNotesReady(loaded.ready)
          }
          const withPhotos = await Promise.all(
            (payload.completions ?? [])
              .filter((row) => row.id && !row.deleted_at && (row.note || row.photo_path))
              .map(async (row) => ({
                id: String(row.id),
                title: String(row.title_snapshot ?? 'Note'),
                note: String(row.note ?? ''),
                photoPath: row.photo_path ? String(row.photo_path) : null,
                photoUrl: row.photo_path ? await sitterNotePhotoUrl(token, String(row.photo_path)) : null,
              })),
          )
          if (!cancel) setNotes(withPhotos)
          return
        }
      }
      const links = await listSitterLinks()
      const link = links.find((item) => item.token === token && sitterLinkOpen(item, new Date().toISOString()))
      if (cancel) return
      if (!link) {
        setMessage('This sitter link is not active. It may have expired or been turned off.')
        return
      }
      setName(link.name)
      setLocalOnly(true)
      setMessage(`You are ${link.name}.`)
      setSnap(await loadSnapshot())
    })()
    return () => {
      cancel = true
    }
  }, [token])

  if (paused) return <PausedBarn owner={false} barnId={null} />

  const lists = snap ? buildToday(snap, new Date()) : null
  const localTasks = lists
    ? [...lists.feeding, ...lists.care, ...lists.other]
        .sort((a, b) => a.at.getTime() - b.at.getTime())
        .map((item) => ({ id: item.task.id, title: item.task.title, time: item.task.time, date: item.date, horses: horsePhrase(item.openHorseIds, snap?.horses ?? [], item.task.horseIds.length === 0) }))
    : tasks.map((task) => ({ ...task, date: localDate(), horses: '' }))

  return (
    <main className="screen sitter">
      <Wordmark />
      <h1>Sitter</h1>
      <p className="hint">{message}</p>
      {localOnly ? <p className="hint">No account needed.</p> : null}
      <div className="stack">
        {localTasks.map((item) => (
          <SitterTask key={`${item.id}:${item.date}`} token={token} task={item} name={name} />
        ))}
      </div>
      {localOnly && snap ? (
        <>
          <JournalNotes date={localDate()} />
          {horsesWithNotes(
            snap.horses.filter((horse) => !horse.deletedAt && !horse.archived),
            snap.journalNotes ?? [],
          ).map((horse) => (
            <JournalNotes key={horse.id} horseId={horse.id} showDate />
          ))}
        </>
      ) : name ? (
        <SitterJournal
          token={token}
          animals={animals}
          notes={journal}
          ready={notesReady}
          authorName={name}
          onAdded={(row) => setJournal((current) => [row, ...current])}
        />
      ) : null}
      {notes.length > 0 ? (
        <section>
          <h2 className="group-label">Chore notes</h2>
          <div className="stack">
            {notes.map((note) => (
              <article key={note.id} className="card">
                <div className="card-title">{note.title}</div>
                {note.note ? <p>{note.note}</p> : null}
                <NotePhoto photoPath={note.photoPath} sitterUrl={note.photoUrl} />
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </main>
  )
}

function linkMissing(error: { message?: string } | null): boolean {
  const message = error?.message ?? ''
  return /schema cache|could not find the function|journal_notes/i.test(message)
}

async function loadSitterJournal(token: string): Promise<{ notes: SitterJournal[]; ready: boolean }> {
  if (!supabase) return { notes: [], ready: false }
  const { data, error } = await supabase.rpc('sitter_journal_notes', { p_token: token })
  if (error) return { notes: [], ready: !linkMissing(error) }
  const rows = Array.isArray(data) ? data : []
  return {
    ready: true,
    notes: rows.map((row) => {
      const item = row as { id?: string; horseId?: string | null; noteDate?: string; body?: string; authorName?: string; createdAt?: string }
      return {
        id: String(item.id ?? ''),
        horseId: item.horseId ? String(item.horseId) : null,
        noteDate: String(item.noteDate ?? '').slice(0, 10),
        body: String(item.body ?? ''),
        authorName: String(item.authorName ?? 'Sitter'),
        createdAt: String(item.createdAt ?? new Date().toISOString()),
      }
    }).filter((row) => row.id && row.body),
  }
}

function toJournal(row: SitterJournal): JournalNote {
  return {
    id: row.id,
    horseId: row.horseId,
    noteDate: row.noteDate,
    body: row.body,
    authorId: null,
    authorName: row.authorName,
    createdAt: row.createdAt,
    updatedAt: row.createdAt,
    deletedAt: null,
    syncStatus: 'synced',
    deviceId: 'sitter-link',
  }
}

function SitterJournal({
  token,
  animals,
  notes,
  ready,
  authorName,
  onAdded,
}: {
  token: string
  animals: SitterAnimal[]
  notes: SitterJournal[]
  ready: boolean
  authorName: string
  onAdded: (row: SitterJournal) => void
}) {
  const today = localDate()
  const saved = notes.map(toJournal)
  const todayNotes = notesForDay(saved, today)
  const horses = horsesWithNotes(animals, saved)
  const [adding, setAdding] = useState(false)
  const [target, setTarget] = useState('')
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function add() {
    const text = body.trim()
    if (!text) {
      setError('Write the note before saving.')
      return
    }
    if (!supabase || !ready) {
      const failure = sitterNoteFailure(true)
      setError(failure.message)
      return
    }
    setBusy(true)
    const horseId = target || null
    const { data, error: saveError } = await supabase.rpc('sitter_add_journal_note', {
      p_token: token,
      p_horse: horseId,
      p_date: today,
      p_body: text,
    })
    setBusy(false)
    if (saveError || !data) {
      const failure = sitterNoteFailure(linkMissing(saveError))
      setError(failure.message)
      return
    }
    onAdded({
      id: String(data),
      horseId,
      noteDate: today,
      body: text,
      authorName,
      createdAt: new Date().toISOString(),
    })
    setBody('')
    setAdding(false)
    setError('')
  }

  return (
    <>
      <SitterNoteList title="Notes" notes={todayNotes} showDate={false} />
      {horses.map((animal) => (
        <SitterNoteList
          key={animal.id}
          title={`${animal.name} notes`}
          notes={notesForHorse(saved, animal.id)}
          showDate
        />
      ))}
      {adding ? (
        <Sheet title="Add a note" onClose={() => setAdding(false)}>
          <form
            className="journal-form"
            onSubmit={(event) => {
              event.preventDefault()
              void add()
            }}
          >
            <label className="field-wrap">
              <span>This note is for</span>
              <select className="field" value={target} onChange={(event) => setTarget(event.target.value)}>
                <option value="">Today</option>
                {animals.map((animal) => (
                  <option key={animal.id} value={animal.id}>{animal.name}</option>
                ))}
              </select>
            </label>
            <label className="field-wrap">
              <span>Note</span>
              <textarea className="field" rows={3} value={body} onChange={(event) => setBody(event.target.value)} />
            </label>
            {error ? <p className="hint warn">{error}</p> : null}
            <button type="submit" className="btn-red" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          </form>
        </Sheet>
      ) : (
        <button type="button" className="btn-clay" onClick={() => setAdding(true)}>Add a note</button>
      )}
    </>
  )
}

function SitterNoteList({
  title,
  notes,
  showDate,
}: {
  title: string
  notes: JournalNote[]
  showDate: boolean
}) {
  const [open, setOpen] = useState(false)
  const preview = notes.slice(0, 3)
  return (
    <section className="journal-block">
      {notes.length === 0 ? null : (
      <button type="button" className="clay journal-open" onClick={() => setOpen(true)}>
        <strong>{title}</strong>
        {preview.length === 0 ? <span className="hint">No notes yet.</span> : null}
        {preview.map((note) => (
          <span key={note.id} className="journal-line">
            {showDate ? <small>{formatLong(note.noteDate)}</small> : null}
            <span>{note.body}</span>
            <small>{note.authorName} · {formatClock(note.createdAt)}</small>
          </span>
        ))}
      </button>
      )}
      {open ? (
        <Sheet title={title} onClose={() => setOpen(false)}>
          {notes.length === 0 ? <p className="hint">No notes yet.</p> : (
            <div className="stack">
              {notes.map((note) => (
                <div key={note.id} className="clay pad">
                  {showDate ? <p className="note-label">{formatLong(note.noteDate)}</p> : null}
                  <p className="care-notes">{note.body}</p>
                  <p className="hint">{note.authorName} · {formatClock(note.createdAt)}</p>
                </div>
              ))}
            </div>
          )}
        </Sheet>
      ) : null}
    </section>
  )
}

function SitterTask({
  token,
  task,
  name,
}: {
  token: string
  task: { id: string; title: string; time: string | null; date: string; horses: string }
  name: string
}) {
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function markDone() {
    if (busy || done) return
    setBusy(true)
    setError('')
    let photoPath: string | null = null
    if (photo) {
      if (!supabase) {
        setError('The photo stayed on this phone. Sign-in is not available for this link.')
        setBusy(false)
        return
      }
      const ticket = await supabase.rpc('sitter_photo_ticket', { p_token: token })
      if (ticket.error || !ticket.data) {
        setError('The photo could not be stored for the barn (upload refused). It is still on this phone.')
        setBusy(false)
        return
      }
      const uploaded = await uploadSitterNotePhoto(String(ticket.data), crypto.randomUUID(), photo)
      if (uploaded.error || !uploaded.photoPath) {
        setError(uploaded.error ?? 'The photo could not be stored for the barn. It is still on this phone.')
        setBusy(false)
        return
      }
      photoPath = uploaded.photoPath
    }
    if (supabase) {
      const { error: saveError } = await supabase.rpc('sitter_complete', {
        p_token: token,
        p_body: {
          taskId: task.id,
          date: task.date,
          title: task.title,
          note,
          photoPath,
          horseIds: [],
          horseNames: [],
          chips: [],
        },
      })
      if (saveError) {
        setError('The note is still on this phone. The barn did not save it.')
        setBusy(false)
        return
      }
    }
    setDone(true)
    setBusy(false)
  }

  return (
    <article className="card">
      <div className="card-title">{task.title}</div>
      <div className="card-meta">
        {task.time ?? 'Anytime'}
        {task.horses ? ` · ${task.horses}` : ''} · {name}
      </div>
      {done ? (
        <p className="hint">Saved for the barn.</p>
      ) : (
        <>
          <textarea className="field note-input" rows={2} placeholder="Type a note..." value={note} onChange={(event) => setNote(event.target.value)} />
          <PhotoField photo={photo} onChange={setPhoto} />
          {error ? <p className="hint warn">{error}</p> : null}
          <button type="button" className="btn-red" disabled={busy} onClick={() => void markDone()}>
            {busy ? 'Saving…' : 'Done'}
          </button>
        </>
      )}
    </article>
  )
}
