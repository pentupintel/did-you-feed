import { useState } from 'react'
import { newId } from '../data/db'
import { formatClock, formatShort, localDate } from '../domain/dates'
import { completionActorName } from '../domain/ownerAccount'
import {
  canDeleteProject,
  canEditProject,
  canMarkDone,
  canPostProject,
  finishedBy,
  finishedProjects,
  isFull,
  isOverdue,
  isSignedUp,
  joinNames,
  liveSignups,
  nameList,
  openProjects,
  planDone,
  planDrop,
  planProjectAdd,
  planProjectEdit,
  planProjectRemove,
  planSignUp,
  PROJECT_DETAILS_MAX,
  PROJECT_NOTE_MAX,
  PROJECT_TITLE_MAX,
  signedUpLabel,
  type ProjectDraft,
} from '../domain/projects'
import type { Project } from '../domain/types'
import { useBarn } from '../state/BarnContext'
import { useAuthSession } from '../state/useAuthSession'
import { BackButton, Sheet } from '../ui/chrome'

/** Who is acting, for stamping a name on a sign-up. */
function useActor() {
  const { snap } = useBarn()
  const session = useAuthSession()
  if (!snap) return null
  const name =
    completionActorName({
      members: snap.members ?? [],
      userId: session.userId,
      peopleName: snap.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
      settingsName: snap.settings.ownerName,
      username: session.username,
      sessionName: session.name,
    }) || 'Someone'
  return {
    userId: session.userId,
    name,
    role: snap.settings.role,
    coOwner: snap.settings.coOwner,
    deviceId: snap.settings.deviceId,
  }
}

function dueText(project: Project, today: string): string | null {
  if (!project.dueDate) return null
  return isOverdue(project, today) ? `Was due ${formatShort(project.dueDate)}` : `Due ${formatShort(project.dueDate)}`
}

/** The Projects tab. Open projects first, then a Finished list. */
export function Projects({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const { snap, canWrite } = useBarn()
  const actor = useActor()
  if (!snap || !actor) return null
  const today = localDate()
  const open = openProjects(snap.projects)
  const finished = finishedProjects(snap.projects)
  const canPost = canWrite && canPostProject(actor.role, actor.coOwner)
  return (
    <div className="screen projects-screen">
      <header className="page-head">
        <div>
          <h1>Projects</h1>
          <p className="date-line">Jobs that need a few helpers. Not daily chores.</p>
        </div>
        {canPost ? (
          <button type="button" className="btn-clay slim" onClick={onNew}>
            Post
          </button>
        ) : null}
      </header>
      {open.length === 0 ? (
        <div className="empty clay">
          <h2>No open projects</h2>
          <p>{canPost ? 'Post a job, like fixing a fence, and helpers can put their name on it.' : 'When the owner posts a job, it shows up here for you to sign up.'}</p>
          {canPost ? (
            <button type="button" className="btn-red" onClick={onNew}>
              Post a project
            </button>
          ) : null}
        </div>
      ) : (
        <div className="stack">
          {open.map((project) => {
            const mine = isSignedUp(snap.projectSignups, project.id, actor.userId)
            const names = nameList(snap.projectSignups, project.id)
            const due = dueText(project, today)
            const late = isOverdue(project, today)
            return (
              <button type="button" key={project.id} className="project-card clay" onClick={() => onOpen(project.id)}>
                <strong>{project.title}</strong>
                <span className="project-meta">
                  <span className={isFull(project, snap.projectSignups) ? 'project-count full' : 'project-count'}>{signedUpLabel(project, snap.projectSignups)}</span>
                  {due ? <span className={late ? 'project-due late' : 'project-due'}>{due}</span> : null}
                </span>
                {names.length > 0 ? <small>{joinNames(names)}</small> : <small>Nobody yet</small>}
                {mine ? <span className="project-you">You're signed up</span> : null}
              </button>
            )
          })}
        </div>
      )}
      {finished.length > 0 ? (
        <section>
          <h2 className="section-label">Finished</h2>
          <div className="stack">
            {finished.map((project) => (
              <button type="button" key={project.id} className="project-card clay finished" onClick={() => onOpen(project.id)}>
                <strong>{project.title}</strong>
                <small>
                  Done by {finishedBy(project, snap.projectSignups) || 'a helper'}
                  {project.doneAt ? ` · ${formatShort(localDate(new Date(project.doneAt)))}` : ''}
                </small>
                {project.doneNote ? <span className="project-note">{project.doneNote}</span> : null}
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

/** One project: who signed up, I'll do it, drop off, mark done, edit, remove. */
export function ProjectDetail({ id, onBack, onEdit }: { id: string; onBack: () => void; onEdit: () => void }) {
  const { snap, canWrite, saveProject, saveProjectSignup } = useBarn()
  const actor = useActor()
  const [finishing, setFinishing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [message, setMessage] = useState('')
  if (!snap || !actor) return null
  const project = (snap.projects ?? []).find((row) => row.id === id && !row.deletedAt)
  if (!project) {
    return (
      <div className="screen">
        <BackButton label="Projects" onClick={onBack} />
        <div className="empty clay">
          <h2>That project isn't here</h2>
        </div>
      </div>
    )
  }
  const signups = snap.projectSignups
  const mine = isSignedUp(signups, project.id, actor.userId)
  const people = liveSignups(signups, project.id)
  const full = isFull(project, signups)
  const who = { role: actor.role, coOwner: actor.coOwner, userId: actor.userId }
  const stamp = { now: new Date().toISOString(), deviceId: actor.deviceId }
  const today = localDate()
  const due = dueText(project, today)
  const done = Boolean(project.doneAt)

  function signUp() {
    const planned = planSignUp({ ...stamp, project: project!, signups, userId: actor!.userId, personName: actor!.name, id: newId() })
    if ('error' in planned) {
      setMessage(planned.error)
      return
    }
    setMessage('')
    void saveProjectSignup(planned.row)
  }

  function drop() {
    const planned = planDrop({ ...stamp, project: project!, signups, userId: actor!.userId })
    if ('error' in planned) {
      setMessage(planned.error)
      return
    }
    setMessage('')
    void saveProjectSignup(planned.row)
  }

  return (
    <div className="screen project-detail">
      <BackButton label="Projects" onClick={onBack} />
      <h1>{project.title}</h1>
      <p className="project-meta">
        {done ? <span className="project-count">Finished</span> : <span className={full ? 'project-count full' : 'project-count'}>{signedUpLabel(project, signups)}</span>}
        {due ? <span className={isOverdue(project, today) ? 'project-due late' : 'project-due'}>{due}</span> : null}
      </p>
      {project.details ? <p className="care-notes project-details">{project.details}</p> : null}
      <h2 className="block-label">{done ? 'Done by' : 'Signed up'}</h2>
      {people.length === 0 ? (
        <p className="hint">{done ? project.doneByName ?? 'A helper' : 'Nobody yet.'}</p>
      ) : (
        <ul className="project-people">
          {people.map((row) => (
            <li key={row.id} className="clay">
              <strong>{row.personName}</strong>
              {row.userId && row.userId === actor.userId ? <small>You</small> : null}
            </li>
          ))}
        </ul>
      )}
      {done ? (
        <div className="clay pad">
          <p className="note-label">
            Marked done by {project.doneByName || 'a helper'}
            {project.doneAt ? ` · ${formatShort(localDate(new Date(project.doneAt)))} ${formatClock(project.doneAt)}` : ''}
          </p>
          {project.doneNote ? <p className="care-notes">{project.doneNote}</p> : <p className="hint">No note.</p>}
        </div>
      ) : null}
      {message ? <p className="hint warn">{message}</p> : null}
      {!done && canWrite ? (
        <div className="project-actions">
          {mine ? (
            <button type="button" className="btn-clay" onClick={drop}>
              Drop off
            </button>
          ) : (
            <button type="button" className="btn-red" disabled={full} onClick={signUp}>
              {full ? 'All spots taken' : "I'll do it"}
            </button>
          )}
          {canMarkDone(project, signups, who) ? (
            <button type="button" className="btn-clay" onClick={() => setFinishing(true)}>
              Mark done
            </button>
          ) : null}
        </div>
      ) : null}
      {canWrite && (canEditProject(project, actor.userId) || canDeleteProject(actor.role, actor.coOwner)) ? (
        <div className="project-actions quiet">
          {canEditProject(project, actor.userId) ? (
            <button type="button" className="btn-quiet" onClick={onEdit}>
              Edit words
            </button>
          ) : null}
          {canDeleteProject(actor.role, actor.coOwner) ? (
            <button type="button" className="btn-quiet" onClick={() => setRemoving(true)}>
              Remove project
            </button>
          ) : null}
        </div>
      ) : null}
      {finishing ? (
        <DoneSheet
          project={project}
          onClose={() => setFinishing(false)}
          onSave={(note) => {
            const planned = planDone({ ...stamp, project, signups, who, personName: actor.name, note })
            if ('error' in planned) return planned.error
            void saveProject(planned.row)
            setFinishing(false)
            return null
          }}
        />
      ) : null}
      {removing ? (
        <Sheet title="Remove project" onClose={() => setRemoving(false)}>
          <p className="hint warn">Remove "{project.title}"? It leaves the list for everyone.</p>
          <button
            type="button"
            className="btn-red"
            onClick={() => {
              const planned = planProjectRemove({ ...stamp, existing: project, role: actor.role, coOwner: actor.coOwner })
              if ('error' in planned) return
              void saveProject(planned.row)
              setRemoving(false)
              onBack()
            }}
          >
            Remove
          </button>
        </Sheet>
      ) : null}
    </div>
  )
}

function DoneSheet({ project, onClose, onSave }: { project: Project; onClose: () => void; onSave: (note: string) => string | null }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  return (
    <Sheet title="Mark done" onClose={onClose}>
      <form
        className="journal-form"
        onSubmit={(event) => {
          event.preventDefault()
          const next = onSave(note)
          if (next) setError(next)
        }}
      >
        <p className="hint">{project.title}</p>
        <label className="field-wrap">
          <span>Note (optional)</span>
          <textarea className="field" rows={4} maxLength={PROJECT_NOTE_MAX} value={note} placeholder="What got done, or what is left" onChange={(event) => setNote(event.target.value)} />
        </label>
        {error ? <p className="hint warn">{error}</p> : null}
        <button type="submit" className="btn-red">Mark done</button>
      </form>
    </Sheet>
  )
}

/** New project, or the author editing their own words. */
export function ProjectForm({ id, onBack, onSaved }: { id?: string; onBack: () => void; onSaved: (id: string) => void }) {
  const { snap, canWrite, saveProject } = useBarn()
  const actor = useActor()
  const existing = id ? (snap?.projects ?? []).find((row) => row.id === id && !row.deletedAt) : undefined
  const [draft, setDraft] = useState<ProjectDraft>({
    title: existing?.title ?? '',
    details: existing?.details ?? '',
    dueDate: existing?.dueDate ?? '',
    needed: String(existing?.needed ?? 2),
  })
  const [error, setError] = useState('')
  if (!snap || !actor) return null
  const set = (patch: Partial<ProjectDraft>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setError('')
  }

  function save() {
    if (!canWrite) return
    const stamp = { now: new Date().toISOString(), deviceId: actor!.deviceId }
    const planned = existing
      ? planProjectEdit({ ...stamp, existing, draft, userId: actor!.userId })
      : planProjectAdd({ ...stamp, draft, id: newId(), authorId: actor!.userId, authorName: actor!.name, role: actor!.role, coOwner: actor!.coOwner })
    if ('error' in planned) {
      setError(planned.error)
      return
    }
    void saveProject(planned.row)
    onSaved(planned.row.id)
  }

  const needed = Number(draft.needed) || 0
  return (
    <div className="screen project-form">
      <BackButton label={existing ? 'Project' : 'Projects'} onClick={onBack} />
      <h1>{existing ? 'Edit project' : 'New project'}</h1>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        <label className="field-wrap">
          <span>Title</span>
          <input className="field" value={draft.title} maxLength={PROJECT_TITLE_MAX} placeholder="Fix the back fence" autoComplete="off" onChange={(event) => set({ title: event.target.value })} />
        </label>
        <label className="field-wrap">
          <span>Details</span>
          <textarea className="field" rows={4} value={draft.details} maxLength={PROJECT_DETAILS_MAX} placeholder="What needs doing, and what to bring" onChange={(event) => set({ details: event.target.value })} />
        </label>
        <label className="field-wrap">
          <span>Due date (optional)</span>
          <input className="field" type="date" value={draft.dueDate} onChange={(event) => set({ dueDate: event.target.value })} />
        </label>
        <div className="field-wrap">
          <span>People needed</span>
          <div className="project-stepper">
            <button type="button" className="btn-clay" aria-label="One fewer person" disabled={needed <= 1} onClick={() => set({ needed: String(Math.max(1, needed - 1)) })}>
              −
            </button>
            <strong aria-live="polite">{needed || 1}</strong>
            <button type="button" className="btn-clay" aria-label="One more person" onClick={() => set({ needed: String(Math.min(50, needed + 1)) })}>
              +
            </button>
          </div>
        </div>
        {error ? <p className="hint warn">{error}</p> : null}
        <button type="submit" className="btn-red">{existing ? 'Save' : 'Post project'}</button>
      </form>
    </div>
  )
}
