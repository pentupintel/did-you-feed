import { useMemo, useState } from 'react'
import { newId } from '../data/db'
import { sendLowFeed } from '../data/lowFeed'
import type { LowFeedPick } from '../domain/lowFeed'
import { barnFeedKinds, completionChips, lowFeedButtonOn, lowFeedButtonPlan, lowFeedKindLabel, lowFeedNotePlan, openLowFeedTask, type LowFeedKind } from '../domain/lowFeedTask'
import { deleteEventPrompt } from '../domain/events'
import { WATER_CHORES } from '../domain/water'
import { applyTaskDelete, canDeleteTask, taskDeleteKind, type TaskDeleteChoice } from '../domain/taskDelete'
import { useAuthSession } from '../state/useAuthSession'
import { localDate, formatTime, relativeDay } from '../domain/dates'
import {
  activeHorses,
  buildUpcoming,
  horsePhrase,
  placement,
  savedTaskMessage,
  type OpenItem,
} from '../domain/schedule'
import {
  EVENT_LABEL,
  HORSE_COLOR_HEX,
  chipScope,
  type BarnEvent,
  type EventType,
  type Repeat,
  type Snapshot,
  type Task,
  type TaskKind,
} from '../domain/types'
import { assignChoices as assignChoicesFor, assignablePeople, canEditAssign, occurrenceOf, planTaskEdit, taskRepeats } from '../domain/assign'
import { useBarn } from '../state/BarnContext'
import { plainTextField } from './plainField'
import { BackButton, HorsePicker, PhotoField, Sheet, SwitchRow } from './chrome'
import { MED_DOSE_UNITS, OTHER_UNIT, planDose, startDose } from '../domain/medDose'
import { CHORE_ALERTS_LABEL, choreAlertsHint, choreAlertsValue, showChoreAlertsSwitch } from '../domain/choreAlerts'
import { initialDayPickerOpen, pickedDaysSummary, taskStartDate } from '../domain/addTask'
import { canEditAnimalCare } from '../domain/memberAccess'
import { feedingChangeBlocked } from '../domain/careRefusal'
import { PickDays } from './PickDays'
import { LowFeedChooser } from './LowFeedChooser'
import { LowFeedPicker } from './LowFeedPicker'
import { animalSkipsFeeding } from '../domain/animalFeeding'
import { CheckoffFeeds } from './AnimalFeedings'
import { PastureFeedings } from './PastureFeedings'
import { isWholeBarnFeeding } from '../domain/pastureFeedings'
import { livePastures } from '../domain/pastures'
import { askWaterLeftOn } from './WaterOff'
import { asksWaterChecked } from '../domain/waterChecked'

/** These moved to the tan buttons. They no longer appear as note chips. */
const HIDDEN_NOTE_CHIPS = new Set(['low on feed', 'water filled'])

/** Blanket is a Care chore, shown where Extra used to be. Extra rows still load and sync. */
const CHORE_TYPES: { id: TaskKind | 'blankets'; label: string }[] = [
  { id: 'feeding', label: 'Feeding' },
  { id: 'hay', label: 'Hay' },
  { id: 'blankets', label: 'Blanket' },
  { id: 'other', label: 'Other' },
  { id: 'med', label: 'Med' },
]

const APPOINTMENT_TYPES: EventType[] = ['vet', 'farrier', 'dentist', 'show', 'other']
const ONE_TIME_CHORE = 'One-time chore'

function choreMark(kind: string): string {
  if (kind === 'feeding') return 'Feed'
  if (kind === 'hay') return 'Hay'
  if (kind === 'care' || kind === 'med') return 'Care'
  return 'Other'
}

function HayMark() {
  return (
    <svg className="chip-ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 16h16M6 16V9l6-3 6 3v7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M9 16v-4h6v4" fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  )
}

function sameChoreName(title: string, label: string): boolean {
  return title.trim().toLowerCase().replace(/\s+/g, ' ') === label.trim().toLowerCase()
}

/** A saved plural name still selects the singular button. It is not rewritten. */
function waterChipSelected(title: string, label: string): boolean {
  if (label === 'Water trough') return sameChoreName(title, 'Water trough') || sameChoreName(title, 'Water troughs')
  if (label === 'Water bucket') return sameChoreName(title, 'Water bucket') || sameChoreName(title, 'Water buckets')
  return sameChoreName(title, label)
}

function blanketTitle(title: string): boolean {
  return sameChoreName(title, 'Blanket') || sameChoreName(title, 'Blankets')
}

function showUndoToast(message: string, undo: () => void) {
  window.dispatchEvent(new CustomEvent('dyf-toast', { detail: { message, undo } }))
}

function showSavedToast(message: string) {
  window.dispatchEvent(new CustomEvent('dyf-toast', { detail: { message, ms: 4000 } }))
}

function hiddenNoteChip(label: string): boolean {
  return HIDDEN_NOTE_CHIPS.has(label.trim().toLowerCase().replace(/\s+/g, ' '))
}

function LowFeedButton() {
  const { snap, saveTask, canWrite } = useBarn()
  const [open, setOpen] = useState(false)
  const kinds = barnFeedKinds(snap?.horses ?? [])
  const on = lowFeedButtonOn(snap?.tasks ?? [], kinds, snap?.completions ?? [])

  return (
    <>
      <button type="button" className={on ? 'feed-toggle on' : 'feed-toggle'} disabled={!canWrite} onClick={() => setOpen(true)}>Low feed</button>
      {open && snap && canWrite ? (
        <LowFeedChooser
          snap={snap}
          onCancel={() => setOpen(false)}
          onConfirm={(kind, picks) => {
            setOpen(false)
            void sendLowFeed({ snap, kind, picks, saveTask })
          }}
        />
      ) : null}
    </>
  )
}

function LowFeedTypeChoices({
  kinds,
  tasks,
  completions,
  onPick,
  onCancel,
}: {
  kinds: LowFeedKind[]
  tasks: Task[]
  completions: Snapshot['completions']
  onPick: (kind: LowFeedKind) => void
  onCancel?: () => void
}) {
  return (
    <div>
      {onCancel ? <BackButton label="Back" onClick={onCancel} /> : null}
      <div className="chips" role="group" aria-label="Which feed is low?">
        {kinds.map((kind) => {
          const open = Boolean(openLowFeedTask(tasks, kind, completions))
          return (
            <button type="button" key={kind} className={open ? 'chip on' : 'chip'} onClick={() => onPick(kind)}>
              {lowFeedKindLabel(kind)}
            </button>
          )
        })}
      </div>
      {onCancel ? (
        <button type="button" className="btn-quiet" onClick={onCancel}>
          Not now
        </button>
      ) : null}
    </div>
  )
}

export function DoneSheet({ item, onClose, onEdit }: { item: OpenItem; onClose: () => void; onEdit?: () => void }) {
  const { snap, complete, canWrite, saveTask, linkPending, features } = useBarn()
  const assigned = occurrenceOf(item.task, item.date, snap?.assignments)
  const session = useAuthSession()
  const horses = activeHorses(snap?.horses ?? [])
  const chips = (snap?.chips ?? [])
    .filter((chip) => !chip.deletedAt && !hiddenNoteChip(chip.label))
    .sort((a, b) => a.sort - b.sort)
  const manyHorses = item.openHorseIds.includes('*') || item.openHorseIds.length > 1
  const pool = item.openHorseIds.includes('*')
    ? horses
    : horses.filter((horse) => item.openHorseIds.includes(horse.id))
  const [water, setWater] = useState(false)
  const [stalls, setStalls] = useState(false)
  const [waterChecked, setWaterChecked] = useState(false)
  const [chosen, setChosen] = useState<string[]>([])
  const [customOn, setCustomOn] = useState(false)
  const [custom, setCustom] = useState('')
  const [note, setNote] = useState('')
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null)
  const [photoError, setPhotoError] = useState('')
  const [savedId, setSavedId] = useState<string | null>(null)
  const [horseFor, setHorseFor] = useState<Record<string, string[]>>({})
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [askingFeed, setAskingFeed] = useState(false)
  const [askingAnimals, setAskingAnimals] = useState(false)
  const [pendingKind, setPendingKind] = useState<LowFeedKind | null>(null)
  const [pendingLabels, setPendingLabels] = useState<string[] | null>(null)
  const today = localDate()
  const deleteKind = taskDeleteKind(item.task)
  const mayDelete = canDeleteTask({
    role: snap?.settings.role,
    userId: session.userId,
    createdBy: item.task.createdBy ?? null,
  })

  const horseChips = chosen.filter((label) => {
    const chip = chips.find((item) => item.label === label)
    return chip ? chipScope(chip) === 'horse' : false
  })
  const showPicker = manyHorses && horseChips.length > 0

  function toggleChip(label: string) {
    setChosen((current) => (current.includes(label) ? current.filter((item) => item !== label) : [...current, label]))
  }

  async function remove(choice: TaskDeleteChoice) {
    const previous = item.task
    const next = applyTaskDelete(previous, item.date, choice, session.userId, new Date().toISOString())
    await saveTask(next)
    setConfirmDelete(false)
    onClose()
    showUndoToast('Task deleted', () => {
      void saveTask(previous)
    })
  }

  async function onDone(pickedFeed?: LowFeedKind, result?: 'given' | 'not_given' | 'skipped') {
    if (saving) return
    setSaving(true)
    setPhotoError('')
    if (savedId) {
      onClose()
      return
    }
    const labels = custom.trim() && customOn ? [...chosen, custom.trim()] : chosen
    const feedPlan = lowFeedNotePlan({
      labels,
      kinds: barnFeedKinds(snap?.horses ?? []),
      chosen: pickedFeed ?? null,
    })
    if (feedPlan.step === 'choose') {
      setAskingFeed(true)
      setSaving(false)
      return
    }
    if (feedPlan.step === 'mark') {
      setPendingKind(feedPlan.kind)
      setPendingLabels(completionChips(labels))
      setAskingFeed(false)
      setAskingAnimals(true)
      setSaving(false)
      return
    }
    try {
      const saved = await complete(item.task.id, item.date, {
        horseIds: item.openHorseIds.includes('*') ? ['*'] : item.openHorseIds,
        waterFilled: water,
        stallsCleaned: stalls,
        waterChecked: markedWater,
        chips: completionChips(labels),
        chipHorses: horseChips.map((label) => ({
          label,
          horseNames: (horseFor[label] ?? [])
            .map((id) => horses.find((horse) => horse.id === id)?.name)
            .filter((name): name is string => Boolean(name)),
        })),
        note,
        photoDataUrl,
        result: result ?? (item.task.kind === 'med' ? 'given' : null),
      })
      if (saved && item.task.kind === 'feeding' && water) askWaterLeftOn(item)
      if (saved?.photoError) {
        setSavedId(saved.id)
        setPhotoError(saved.photoError)
        return
      }
      onClose()
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : 'The photo could not be stored for the barn. It is still on this phone.')
    } finally {
      setSaving(false)
    }
  }

  async function commitLowFeed(kind: LowFeedKind, picks: LowFeedPick[]) {
    if (saving || picks.length === 0) return
    setSaving(true)
    setPhotoError('')
    setAskingAnimals(false)
    const labels = pendingLabels ?? completionChips(custom.trim() && customOn ? [...chosen, custom.trim()] : chosen)
    try {
      const saved = await complete(item.task.id, item.date, {
        horseIds: item.openHorseIds.includes('*') ? ['*'] : item.openHorseIds,
        waterFilled: water,
        stallsCleaned: stalls,
        waterChecked: markedWater,
        chips: labels,
        chipHorses: horseChips.map((label) => ({
          label,
          horseNames: (horseFor[label] ?? [])
            .map((id) => horses.find((horse) => horse.id === id)?.name)
            .filter((name): name is string => Boolean(name)),
        })),
        note,
        photoDataUrl,
      })
      if (snap) {
        await sendLowFeed({ snap, kind, picks, saveTask, completionId: saved?.id ?? null })
      }
      if (saved && item.task.kind === 'feeding' && water) askWaterLeftOn(item)
      if (saved?.photoError) {
        setSavedId(saved.id)
        setPhotoError(saved.photoError)
        return
      }
      onClose()
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : 'The photo could not be stored for the barn. It is still on this phone.')
    } finally {
      setSaving(false)
    }
  }

  const noteFeed = lowFeedButtonPlan(barnFeedKinds(snap?.horses ?? []))
  const askWater = item.task.kind === 'feeding' && asksWaterChecked(snap?.settings.askWaterChecked)
  const markedWater = askWater && waterChecked

  return (
    <Sheet title={item.task.title} onClose={onClose}>
      <p className="sheet-sub">
        Due {formatTime(item.task.time)} · {relativeDay(item.date, today)}
        {item.med ? ` · Day ${item.med.day} of ${item.med.total}` : ''}
        {' · '}
        {horsePhrase(item.openHorseIds, horses, item.task.horseIds.length === 0)}
        {assigned.assigneeName ? ` · ${assigned.assigneeName}` : ''}
      </p>
      {onEdit ? (
        <button type="button" className="btn-quiet" onClick={onEdit}>
          Edit or assign
        </button>
      ) : null}
      {item.task.notes?.trim() ? <p className="hint">{item.task.notes.trim()}</p> : null}
      {item.task.kind === 'med' ? (
        <div className="chips">
          <button type="button" className="chip on" disabled={saving || !canWrite} onClick={() => void onDone(undefined, 'given')}>Given</button>
          <button type="button" className="chip" disabled={saving || !canWrite} onClick={() => void onDone(undefined, 'not_given')}>Not given</button>
          <button type="button" className="chip" disabled={saving || !canWrite} onClick={() => void onDone(undefined, 'skipped')}>Skipped</button>
        </div>
      ) : null}
      <button type="button" className="done-btn" disabled={saving || !canWrite} onClick={() => void onDone()}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 12l5 5L20 7" fill="none" stroke="white" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        DONE
      </button>

      {item.task.kind === 'feeding' && !linkPending && features.pastures && isWholeBarnFeeding(item.task) && livePastures(snap?.pastures).length > 0 ? (
        <PastureFeedings
          task={item.task}
          horses={snap?.horses ?? []}
          pastures={snap?.pastures ?? []}
          lines={snap?.feedLines ?? []}
          feedings={snap?.animalFeedings ?? []}
          meals={snap?.mealItems ?? []}
          openHorseIds={item.openHorseIds}
        />
      ) : item.task.kind === 'feeding' ? (
        <CheckoffFeeds
          task={item.task}
          horses={snap?.horses ?? []}
          lines={snap?.feedLines ?? []}
          feedings={snap?.animalFeedings ?? []}
          meals={snap?.mealItems ?? []}
          loading={linkPending}
        />
      ) : null}
      {item.task.kind === 'feeding' ? (
        <div className="feed-actions">
          <button type="button" className={water ? 'feed-toggle on' : 'feed-toggle'} onClick={() => setWater(!water)}>
            Water filled
          </button>
          <button type="button" className={stalls ? 'feed-toggle on' : 'feed-toggle'} onClick={() => setStalls(!stalls)}>
            Stalls cleaned
          </button>
          {canWrite ? <LowFeedButton /> : null}
        </div>
      ) : null}
      {askWater ? (
        <label className="water-checked">
          <input type="checkbox" checked={waterChecked} onChange={(event) => setWaterChecked(event.target.checked)} />
          Water checked
        </label>
      ) : null}

      <p className="note-label">Add a note (optional)</p>
      <div className="chips">
        {chips.map((chip) => (
          <button
            type="button"
            key={chip.id}
            className={chosen.includes(chip.label) ? 'chip on' : 'chip'}
            onClick={() => toggleChip(chip.label)}
          >
            {chip.label}
          </button>
        ))}
        <button type="button" className={customOn ? 'chip on' : 'chip'} onClick={() => setCustomOn(!customOn)}>
          + Custom
        </button>
      </div>
      {customOn ? (
        <input
          className="field"
          {...plainTextField}
          name="task-note"
          id="task-note"
          placeholder="Custom note"
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
        />
      ) : null}
      {askingFeed ? (
        <LowFeedTypeChoices
          kinds={noteFeed.mode === 'choose' ? noteFeed.kinds : []}
          tasks={snap?.tasks ?? []}
          completions={snap?.completions ?? []}
          onPick={(kind) => void onDone(kind)}
          onCancel={() => setAskingFeed(false)}
        />
      ) : null}
      {askingAnimals && pendingKind ? (
        <LowFeedPicker
          horses={(snap?.horses ?? []).filter((horse) => {
            if (horse.deletedAt || horse.archived) return false
            if (item.task.kind !== 'feeding') return true
            return !animalSkipsFeeding(horse, item.task.id, snap?.animalFeedings ?? [])
          })}
          lines={(snap?.feedLines ?? []).filter((line) => !line.deletedAt)}
          picks={[]}
          onClose={() => setAskingAnimals(false)}
          onConfirm={(picks) => void commitLowFeed(pendingKind, picks)}
        />
      ) : null}
      <textarea className="field note-input" rows={2} {...plainTextField} name="task-note-text" id="task-note-text" placeholder="Type a note..." value={note} onChange={(event) => setNote(event.target.value)} />
      <PhotoField photo={photoDataUrl} onChange={setPhotoDataUrl} />
      {photoError ? <p className="hint warn">{photoError}</p> : null}

      {mayDelete ? (
        <button type="button" className="delete-task" onClick={() => setConfirmDelete(true)}>
          Delete task
        </button>
      ) : null}
      {confirmDelete ? (
        <div className="delete-dialog" role="dialog" aria-label="Delete this task?">
          <BackButton label="Back" onClick={() => setConfirmDelete(false)} />
          <p>Delete this task?</p>
          {deleteKind === 'recurring' ? (
            <>
              <button type="button" className="btn-red" onClick={() => void remove('today')}>
                Just today
              </button>
              <button type="button" className="btn-red" onClick={() => void remove('future')}>
                This and all future
              </button>
            </>
          ) : (
            <button type="button" className="btn-red" onClick={() => void remove('all')}>
              Delete
            </button>
          )}
          <button type="button" className="btn-quiet" onClick={() => setConfirmDelete(false)}>
            Cancel
          </button>
        </div>
      ) : null}

      {showPicker ? (
        <div className="picker show">
          <p className="picker-label">Which animal for {horseChips.join(', ')}?</p>
          <div className="picker-row">
            {pool.map((horse) => {
              const on = horseChips.every((label) => (horseFor[label] ?? []).includes(horse.id))
              return (
                <button
                  type="button"
                  key={horse.id}
                  className={on ? 'phorse on' : 'phorse'}
                  onClick={() => {
                    setHorseFor((current) => {
                      const next = { ...current }
                      for (const label of horseChips) {
                        const list = next[label] ?? []
                        next[label] = list.includes(horse.id) ? list.filter((id) => id !== horse.id) : [...list, horse.id]
                      }
                      return next
                    })
                  }}
                >
                  <span className="avatar" style={{ background: HORSE_COLOR_HEX[horse.color] }} />
                  {horse.name}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}
    </Sheet>
  )
}

export function UpcomingSheet({
  onClose,
  onAdd,
  onOpenTask,
  onEditTask,
  onEditEvent,
}: {
  onClose: () => void
  onAdd: () => void
  onOpenTask: (item: OpenItem) => void
  onEditTask: (item: OpenItem) => void
  onEditEvent: (id: string) => void
}) {
  const { snap, canWrite } = useBarn()
  const rows = useMemo(() => (snap ? buildUpcoming(snap, new Date()) : []), [snap])
  const today = localDate()
  return (
    <Sheet
      title="Upcoming"
      onClose={onClose}
      extra={
        <button type="button" className="add-btn round" onClick={onAdd} aria-label="Add a task">
          +
        </button>
      }
    >
      {rows.length === 0 ? (
        <div className="empty tight">
          <h3>Nothing coming up</h3>
          <p>Tomorrow's chores and later visits show here.</p>
        </div>
      ) : (
        <div className="stack">
          {rows.map((row) =>
            row.event ? (
              canWrite ? (
                <button type="button" key={row.event.id} className="up-row" onClick={() => onEditEvent(row.event!.id)}>
                  <span className="up-ico">{EVENT_LABEL[row.event.type]}</span>
                  <span>
                    <strong>{row.event.title}</strong>
                    <small>
                      {horsePhrase(row.event.horseIds, snap?.horses ?? [], row.event.horseIds.length === 0)} · {formatTime(row.event.time)} · {relativeDay(row.date, today)}
                    </small>
                  </span>
                </button>
              ) : (
                <div key={row.event.id} className="up-row">
                  <span className="up-ico">{EVENT_LABEL[row.event.type]}</span>
                  <span>
                    <strong>{row.event.title}</strong>
                    <small>
                      {horsePhrase(row.event.horseIds, snap?.horses ?? [], row.event.horseIds.length === 0)} · {formatTime(row.event.time)} · {relativeDay(row.date, today)}
                    </small>
                  </span>
                </div>
              )
            ) : row.task ? (
              <div key={row.task.task.id + row.date} className="up-row">
                {/* Same rule as the Calendar: a day that has not started cannot be checked off. Tapping a row here opens Edit. */}
                <button
                  type="button"
                  className="card-main"
                  onClick={() => (row.date > today && canWrite ? onEditTask(row.task!) : row.date > today ? undefined : onOpenTask(row.task!))}
                >
                  <span className="up-ico">{row.task.task.kind === 'hay' ? <HayMark /> : choreMark(row.task.task.kind)}</span>
                  <span>
                    <strong>{row.task.task.title}</strong>
                    <small>
                      {horsePhrase(row.task.openHorseIds, snap?.horses ?? [], row.task.task.horseIds.length === 0)} · {formatTime(row.task.task.time)} · {relativeDay(row.date, today)}
                    </small>
                  </span>
                </button>
                {canWrite ? (
                  <button type="button" className="card-edit" onClick={() => onEditTask(row.task!)}>
                    Edit
                  </button>
                ) : null}
              </div>
            ) : null,
          )}
        </div>
      )}
    </Sheet>
  )
}

export interface AddSeed {
  taskId?: string
  eventId?: string
  date?: string
  preset?: 'task' | 'event'
}

export function AddSheet({ seed, onClose }: { seed: AddSeed; onClose: () => void }) {
  const { snap, saveTask, saveAssignment, saveEvent, removeTask, removeEvent, canWrite } = useBarn()
  const session = useAuthSession()
  const existingTask = snap?.tasks.find((task) => task.id === seed.taskId && !task.deletedAt)
  const existingEvent = snap?.events.find((event) => event.id === seed.eventId && !event.deletedAt)
  const deviceId = snap?.settings.deviceId ?? 'device'
  const horses = snap?.horses ?? []
  const canFeed = Boolean(snap) && canEditAnimalCare(snap?.settings.role, snap?.settings.coOwner)
  const ownerEdit = canEditAssign(snap?.settings.role, snap?.settings.coOwner)
  const occ = existingTask && seed.date ? occurrenceOf(existingTask, seed.date, snap?.assignments) : null
  const repeats = existingTask ? taskRepeats(existingTask) : false

  const [mode, setMode] = useState<'task' | 'event'>(existingEvent || seed.preset === 'event' ? 'event' : 'task')
  const [kind, setKind] = useState<TaskKind>(existingTask?.kind ?? (canFeed ? 'feeding' : 'care'))
  const [eventType, setEventType] = useState<EventType>(existingEvent?.type ?? 'farrier')
  const [title, setTitle] = useState(existingTask?.title ?? existingEvent?.title ?? '')
  const [titleTouched, setTitleTouched] = useState(Boolean(existingTask || existingEvent))
  const [horseIds, setHorseIds] = useState<string[]>(existingTask?.horseIds ?? existingEvent?.horseIds ?? [])
  const initialTime = occ ? occ.time : existingTask ? existingTask.time : existingEvent ? existingEvent.time : '07:00'
  const [time, setTime] = useState(initialTime ?? '07:00')
  const [anytime, setAnytime] = useState(initialTime === null)
  const openedOn = taskStartDate(existingTask || existingEvent ? undefined : seed.date, localDate())
  const [startDate, setStartDate] = useState(existingTask?.startDate ?? existingEvent?.date ?? openedOn)
  const [repeatMode, setRepeatMode] = useState<'once' | 'daily' | 'weekdays' | 'days' | 'picked'>(
    !existingTask
      ? 'picked'
      : existingTask.repeat.type === 'dates'
        ? 'picked'
        : existingTask.spanDays
          ? 'days'
          : existingTask.kind === 'med'
            ? 'days'
            : existingTask.repeat.type,
  )
  const [pickedDates, setPickedDates] = useState<string[]>(
    existingTask?.repeat.type === 'dates'
      ? [...existingTask.repeat.dates].sort()
      : existingTask?.repeat.type === 'once'
        ? [existingTask.startDate]
        : existingTask
          ? []
          : [openedOn],
  )
  const [days] = useState<number[]>(
    existingTask?.repeat.type === 'weekdays' ? existingTask.repeat.days : [1, 2, 3, 4, 5],
  )
  const [showOnCalendar, setShowOnCalendar] = useState(existingTask?.showOnCalendar ?? true)
  const alertsSwitch = showChoreAlertsSwitch(snap?.settings.role, snap?.settings.coOwner)
  const [alertsOn, setAlertsOn] = useState(existingTask ? existingTask.alerts !== false : true)
  const [remindEveryone, setRemindEveryone] = useState(existingEvent?.remind !== false)
  const [oneTimeChore, setOneTimeChore] = useState(
    Boolean(existingTask && existingTask.kind === 'other' && existingTask.repeat.type === 'once' && existingTask.showOnCalendar),
  )
  const [pin, setPin] = useState(existingTask?.pinToTodayOn === localDate())
  const [medDays, setMedDays] = useState(
    String(
      existingTask?.spanDays && existingTask.spanDays > 0
        ? existingTask.spanDays
        : existingTask?.medDays && existingTask.medDays > 0
          ? existingTask.medDays
          : 7,
    ),
  )
  const [picking, setPicking] = useState(initialDayPickerOpen)
  const [doseStart] = useState(() => startDose(existingTask?.dose))
  const [doseAmount, setDoseAmount] = useState(doseStart.amount)
  const [doseUnit, setDoseUnit] = useState(doseStart.unit)
  const [doseOther, setDoseOther] = useState(doseStart.other)
  const dosePlan = planDose({ amount: doseAmount, unit: doseUnit, other: doseOther, legacy: doseStart.legacy })
  const dose = 'dose' in dosePlan ? dosePlan.dose : ''
  const [choreType, setChoreType] = useState<string | null>(existingTask?.choreType ?? null)
  const [wholeBarn, setWholeBarn] = useState(
    Boolean((existingTask ?? existingEvent) && (existingTask?.horseIds ?? existingEvent?.horseIds ?? []).length === 0),
  )
  const [notes, setNotes] = useState(occ?.notes ?? existingTask?.notes ?? existingEvent?.notes ?? '')
  const [assigneeId, setAssigneeId] = useState<string | null>(occ?.personId ?? existingTask?.assigneePersonId ?? null)
  const [scope, setScope] = useState<'day' | 'always'>(repeats && seed.date ? 'day' : 'always')
  const assignChoices = assignChoicesFor(snap?.people ?? [], snap?.members ?? [], snap?.settings.userId ?? null, {
    id: occ?.personId ?? existingTask?.assigneePersonId ?? null,
    name: occ?.assigneeName ?? existingTask?.assigneeName ?? null,
  })
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmTaskDelete, setConfirmTaskDelete] = useState(false)
  const [saving, setSaving] = useState(false)

  const picked = [...pickedDates].sort()
  const repeat: Repeat =
    repeatMode === 'picked'
      ? { type: 'dates', dates: picked }
      : repeatMode === 'weekdays'
        ? { type: 'weekdays', days }
        : repeatMode === 'daily' || repeatMode === 'days'
          ? { type: 'daily' }
          : { type: 'once' }
  const asMed = kind === 'med' || (repeatMode === 'days' && kind === 'care')

  const draft: Task = {
    id: existingTask?.id ?? 'draft',
    title: title || 'Task',
    kind: asMed ? 'med' : kind,
    horseIds,
    time: anytime ? null : time,
    startDate: repeatMode === 'picked' && picked.length > 0 ? picked[0]! : startDate,
    endDate: repeatMode === 'picked' && picked.length > 0 ? picked[picked.length - 1]! : repeatMode === 'once' ? null : existingTask?.endDate ?? null,
    repeat: asMed || repeatMode === 'days' ? { type: 'daily' } : repeat,
    pinToTodayOn: null,
    showOnCalendar,
    alerts: choreAlertsValue({ canChoose: alertsSwitch, chosen: alertsOn, existing: existingTask }),
    medDays: asMed ? Math.max(1, Number(medDays) || 1) : null,
    spanDays: !asMed && repeatMode === 'days' ? Math.max(1, Number(medDays) || 1) : null,
    dose: dose || null,
    notes,
    choreType,
    createdAt: '',
    updatedAt: '',
    deletedAt: null,
    syncStatus: 'local',
    deviceId,
  }
  const where = placement(draft, new Date())
  const showPin = mode === 'task' && !where.autoOnToday

  function chooseWater(title: string) {
    setMode('task')
    setOneTimeChore(false)
    setKind('care')
    if (!titleTouched) setTitle(title)
    setChoreType(/trough/i.test(title) ? 'water_trough' : 'water_bucket')
    setAnytime(true)
    setRepeatMode('picked')
    setPickedDates((current) => (current.length > 0 ? current : [localDate()]))
    setShowOnCalendar(true)
  }

  function chooseKind(next: TaskKind) {
    setMode('task')
    setOneTimeChore(false)
    setKind(next)
    setChoreType(null)
    if (!titleTouched) {
      setTitle(next === 'feeding' ? 'Morning feed' : next === 'hay' ? 'Hay' : next === 'med' ? 'Medication' : '')
    }
  }

  function chooseBlankets() {
    setMode('task')
    setOneTimeChore(false)
    setKind('care')
    if (!titleTouched) setTitle('Blanket')
    setChoreType('blanket')
    setAnytime(false)
    setTime('17:15')
    setRepeatMode('picked')
    setPickedDates((current) => (current.length > 0 ? current : [localDate()]))
    setShowOnCalendar(true)
  }

  function chooseOneTimeChore() {
    setMode('task')
    setOneTimeChore(true)
    setKind('other')
    setChoreType(null)
    setRepeatMode('picked')
    setPickedDates((current) => (current.length > 0 ? current : [localDate()]))
    setShowOnCalendar(true)
    if (!titleTouched) setTitle('')
  }

  function chooseEvent(next: EventType) {
    setMode('event')
    setOneTimeChore(false)
    setEventType(next)
    setChoreType(null)
    if (!titleTouched) setTitle(EVENT_LABEL[next])
  }

  async function onSave() {
    const clean = title.trim() || (oneTimeChore ? ONE_TIME_CHORE : '')
    if (!clean) {
      setError('Give it a name.')
      return
    }
    if (mode === 'task' && kind !== 'med' && repeatMode === 'weekdays' && days.length === 0) {
      setError('Pick at least one day.')
      return
    }
    if (mode === 'task' && repeatMode === 'picked' && picked.length === 0) {
      setError('Pick at least one day.')
      return
    }
    if (horseIds.length === 0 && !wholeBarn) {
      setError('Choose whole barn, or pick the animals.')
      return
    }
    if (mode === 'task' && kind === 'med') {
      const count = Number(medDays)
      if (!Number.isFinite(count) || count < 1 || count > 90) {
        setError('A medication course is between 1 and 90 days.')
        return
      }
      if ('error' in dosePlan) {
        setError(dosePlan.error)
        return
      }
      if (!notes.trim()) {
        setError('Add the instructions.')
        return
      }
      if (anytime || !time) {
        setError('A medication needs a time.')
        return
      }
    }
    setSaving(true)
    setError('')
    let savedNotice: Task | null = null
    try {
      if (mode === 'event') {
        const now = new Date().toISOString()
        const event: BarnEvent = {
          id: existingEvent?.id ?? newId(),
          title: clean,
          type: eventType,
          date: startDate,
          time: anytime ? null : time,
          horseIds,
          notes: notes.trim(),
          attended: existingEvent?.attended ?? false,
          remind: remindEveryone,
          createdAt: existingEvent?.createdAt ?? now,
          updatedAt: now,
          deletedAt: null,
          syncStatus: 'local',
          deviceId,
        }
        await saveEvent(event)
      } else {
        const now = new Date().toISOString()
        if (existingTask && !ownerEdit) {
          setError('Only the barn owner can edit or assign a task.')
          setSaving(false)
          return
        }
        if (
          feedingChangeBlocked({
            role: snap?.settings.role,
            coOwner: snap?.settings.coOwner,
            previousKind: existingTask?.kind,
            nextKind: kind,
          })
        ) {
          setError('Only an owner or co-owner can change a feeding.')
          setSaving(false)
          return
        }
        const people = assignablePeople(snap?.people ?? [], snap?.members ?? [], snap?.settings.userId ?? null)
        const picked = people.find((person) => person.id === assigneeId) ?? null
        // An older assignment to a label name is no longer offered, but saving an edit keeps it as it was.
        const savedAssigneeId = occ?.personId ?? existingTask?.assigneePersonId ?? null
        const savedAssigneeName = occ?.assigneeName ?? existingTask?.assigneeName ?? null
        const chosen =
          picked ?? (assigneeId && assigneeId === savedAssigneeId && savedAssigneeName ? { id: assigneeId, name: savedAssigneeName } : null)
        if (existingTask && seed.date && ownerEdit) {
          const plan = planTaskEdit({
            role: snap?.settings.role,
            coOwner: snap?.settings.coOwner,
            today: localDate(),
            date: seed.date,
            task: {
              ...existingTask,
              ...draft,
              id: existingTask.id,
              createdAt: existingTask.createdAt,
              createdBy: existingTask.createdBy,
              deletedBy: existingTask.deletedBy,
              skipDates: existingTask.skipDates,
              assigneePersonId: existingTask.assigneePersonId ?? null,
              assigneeName: existingTask.assigneeName ?? null,
            },
            rows: snap?.assignments,
            scope: repeats ? scope : 'always',
            personId: chosen?.id ?? null,
            assigneeName: chosen?.name ?? null,
            title: clean,
            time: anytime ? null : time,
            notes: notes.trim(),
            horseIds,
            now,
            deviceId,
            assignmentId: newId(),
          })
          if (!plan.ok) {
            setError(plan.reason === 'past' ? 'Past days stay as they were.' : 'Only the barn owner can edit or assign a task.')
            setSaving(false)
            return
          }
          const saved = {
            ...plan.task,
            dose: kind === 'med' ? dose.trim() || null : null,
            pinToTodayOn: showPin && pin ? localDate() : null,
            createdBy: existingTask.createdBy ?? session.userId,
            deletedBy: existingTask.deletedBy ?? null,
            skipDates: (existingTask.skipDates ?? []).filter((day) => repeat.type !== 'dates' || !repeat.dates.includes(day)),
          }
          await saveTask(saved)
          savedNotice = saved
          if (plan.assignment) await saveAssignment(plan.assignment)
        } else {
        const task: Task = {
          ...draft,
          id: existingTask?.id ?? newId(),
          title: clean,
          notes: notes.trim(),
          dose: kind === 'med' ? dose.trim() || null : null,
          pinToTodayOn: showPin && pin ? localDate() : null,
          createdAt: existingTask?.createdAt ?? now,
          updatedAt: now,
          createdBy: existingTask?.createdBy ?? session.userId,
          deletedBy: existingTask?.deletedBy ?? null,
          skipDates: (existingTask?.skipDates ?? []).filter((day) => repeat.type !== 'dates' || !repeat.dates.includes(day)),
          assigneePersonId: ownerEdit ? (chosen?.id ?? null) : existingTask?.assigneePersonId ?? null,
          assigneeName: ownerEdit ? (chosen?.name ?? null) : existingTask?.assigneeName ?? null,
        }
        await saveTask(task)
        savedNotice = task
        }
      }
      if (savedNotice) showSavedToast(savedTaskMessage(savedNotice, new Date()))
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save that.')
      setSaving(false)
    }
  }

  async function onRemove() {
    if (!canWrite || !existingTask) return
    await removeTask(existingTask.id)
    onClose()
  }

  async function onDeleteEvent() {
    if (!canWrite || !existingEvent) return
    await removeEvent(existingEvent.id)
    onClose()
  }

  const heading = existingTask || existingEvent ? 'Edit' : 'Add a task'

  return (
    <Sheet
      title={heading}
      onClose={onClose}
      footer={
        <div className="stack">
          {error ? <p className="hint warn">{error}</p> : null}
          {existingEvent && confirmDelete && canWrite ? (
            <>
              <BackButton label="Back" onClick={() => setConfirmDelete(false)} />
              <p className="hint warn">{deleteEventPrompt(title)}</p>
              <button type="button" className="btn-red" disabled={saving} onClick={() => void onDeleteEvent()}>
                Delete
              </button>
              <button type="button" className="btn-quiet" onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
            </>
          ) : existingTask && confirmTaskDelete && canWrite ? (
            <>
              <BackButton label="Back" onClick={() => setConfirmTaskDelete(false)} />
              <p className="hint warn">Delete {title.trim() || 'this chore'}? It leaves the list. Past check-offs stay.</p>
              <button type="button" className="btn-red" disabled={saving} onClick={() => void onRemove()}>
                Delete
              </button>
              <button type="button" className="btn-quiet" onClick={() => setConfirmTaskDelete(false)}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn-red" disabled={saving || !canWrite} onClick={() => void onSave()}>
                {existingEvent ? 'Save' : 'Save task'}
              </button>
              {canWrite && existingEvent && canEditAnimalCare(snap?.settings.role, snap?.settings.coOwner) ? (
                <button type="button" className="btn-quiet" onClick={() => setConfirmDelete(true)}>
                  Delete
                </button>
              ) : null}
              {canWrite && existingTask && canEditAnimalCare(snap?.settings.role, snap?.settings.coOwner) ? (
                <button type="button" className="btn-quiet" onClick={() => setConfirmTaskDelete(true)}>
                  Delete
                </button>
              ) : null}
            </>
          )}
        </div>
      }
    >
      {!existingEvent ? (
        <>
          <h3 className="block-label">Chore</h3>
          <div className="chips">
            {WATER_CHORES.map((label) => (
              <button
                type="button"
                key={label}
                className={mode === 'task' && kind === 'care' && waterChipSelected(title, label) ? 'chip on' : 'chip'}
                onClick={() => chooseWater(label)}
              >
                {label}
              </button>
            ))}
            {CHORE_TYPES.filter((option) => option.id !== 'feeding' || canFeed).map((option) => {
              const blanketsOn = mode === 'task' && kind === 'care' && blanketTitle(title)
              const on =
                option.id === 'blankets'
                  ? blanketsOn
                  : mode === 'task' && kind === option.id && !(option.id === 'other' && oneTimeChore)
              return (
                <button
                  type="button"
                  key={option.id}
                  className={on ? 'chip on' : 'chip'}
                  onClick={() => (option.id === 'blankets' ? chooseBlankets() : chooseKind(option.id))}
                >
                  {option.id === 'hay' ? <HayMark /> : null}
                  {option.label}
                </button>
              )
            })}
            <button
              type="button"
              className={oneTimeChore ? 'chip on' : 'chip'}
              onClick={chooseOneTimeChore}
            >
              {ONE_TIME_CHORE}
            </button>
          </div>
        </>
      ) : null}

      {!existingTask ? (
        <>
          <h3 className="block-label">Appointment</h3>
          <div className="chips">
            {APPOINTMENT_TYPES.map((option) => (
              <button
                type="button"
                key={option}
                className={mode === 'event' && eventType === option ? 'chip on' : 'chip'}
                onClick={() => chooseEvent(option)}
              >
                {EVENT_LABEL[option]}
              </button>
            ))}
          </div>
        </>
      ) : null}

      <label className="field-wrap">
        <span>Name</span>
        <input
          className="field"
          {...plainTextField}
          name="task-title"
          id="task-title"
          value={title}
          placeholder={mode === 'event' ? EVENT_LABEL[eventType] : 'What needs doing?'}
          onChange={(event) => {
            setTitleTouched(true)
            setTitle(event.target.value)
          }}
        />
      </label>

      <h3 className="block-label">Animals</h3>
      <div className="chips">
        <button
          type="button"
          className={wholeBarn && horseIds.length === 0 ? 'chip on' : 'chip'}
          onClick={() => {
            setWholeBarn(true)
            setHorseIds([])
          }}
        >
          Whole barn
        </button>
      </div>
      <HorsePicker
        horses={horses}
        selected={horseIds}
        onChange={(ids) => {
          setWholeBarn(false)
          setHorseIds(ids)
        }}
      />
      <p className="hint">
        {wholeBarn && horseIds.length === 0
          ? 'This is for the whole barn.'
          : horseIds.length > 0
            ? `For ${horseIds.length} ${horseIds.length === 1 ? 'animal' : 'animals'}.`
            : 'Choose whole barn, or pick the animals.'}
      </p>

      <div className="pair">
        <label className="field-wrap">
          <span>Date</span>
          <input className="field" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
        </label>
        <label className="field-wrap">
          <span>Time</span>
          <input
            className="field"
            type="time"
            value={time ?? '07:00'}
            disabled={anytime}
            onChange={(event) => setTime(event.target.value)}
          />
        </label>
      </div>
      {mode === 'event' || kind !== 'feeding' ? (
        <SwitchRow label="Anytime" hint="No clock time" on={anytime} onChange={setAnytime} />
      ) : null}

      {mode === 'task' && kind !== 'med' ? (
        <>
          <h3 className="block-label">Duration</h3>
          <div className="feed-card-actions">
            <button type="button" className={repeatMode === 'daily' ? 'chip on' : 'chip'} onClick={() => setRepeatMode('daily')}>
              Every day
            </button>
            <button
              type="button"
              className="btn-clay"
              onClick={() => {
                setPickedDates((current) => (current.length > 0 ? current : [startDate || localDate()]))
                setRepeatMode('picked')
                setPicking(true)
              }}
            >
              Pick days
            </button>
            <p className="hint">
              {repeatMode === 'picked' || repeatMode === 'once'
                ? pickedDaysSummary(picked.length > 0 ? picked : [startDate])
                : repeatMode === 'daily'
                  ? 'Every day'
                  : repeatMode === 'weekdays'
                    ? 'Certain weekdays'
                    : 'A run of days'}
            </p>
          </div>
          {picking ? (
            <PickDays
              dates={picked.length > 0 ? picked : [startDate || localDate()]}
              onChange={setPickedDates}
              onClose={() => setPicking(false)}
              onDone={() => {
                setRepeatMode('picked')
                setPicking(false)
              }}
            />
          ) : null}
        </>
      ) : null}

      {mode === 'task' && (kind === 'med' || repeatMode === 'days') ? (
        <label className="field-wrap">
          <span>How many days</span>
          <input
            className="field"
            inputMode="numeric"
            value={medDays}
            onChange={(event) => setMedDays(event.target.value)}
          />
        </label>
      ) : null}
      {mode === 'task' && kind === 'med' ? (
        <div className="dose-fields">
          <h3 className="block-label">Dose</h3>
          {doseStart.legacy ? (
            <p className="hint dose-legacy">
              Dose as written: <strong>{doseStart.legacy}</strong>. Leave Amount and Unit empty to keep it.
            </p>
          ) : null}
          <div className="pair">
            <label className="field-wrap">
              <span>Amount</span>
              <input
                className="field"
                {...plainTextField}
                inputMode="decimal"
                name="task-dose-amount"
                id="task-dose-amount"
                value={doseAmount}
                placeholder="e.g. 1"
                onChange={(event) => setDoseAmount(event.target.value)}
              />
            </label>
            <label className="field-wrap">
              <span>Unit</span>
              <select className="field" name="task-dose-unit" id="task-dose-unit" value={doseUnit} onChange={(event) => setDoseUnit(event.target.value)}>
                <option value="">Pick one</option>
                {MED_DOSE_UNITS.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.one}
                  </option>
                ))}
                <option value={OTHER_UNIT}>Other</option>
              </select>
            </label>
          </div>
          {doseUnit === OTHER_UNIT ? (
            <label className="field-wrap">
              <span>Other unit</span>
              <input
                className="field"
                {...plainTextField}
                name="task-dose-other"
                id="task-dose-other"
                value={doseOther}
                placeholder="puff"
                onChange={(event) => setDoseOther(event.target.value)}
              />
            </label>
          ) : null}
          {doseAmount.trim() && 'dose' in dosePlan ? <p className="hint">Shows as: {dosePlan.dose}</p> : null}
        </div>
      ) : null}

      {mode === 'task' ? (
        <div className="stack">
          {where.autoOnToday ? (
            <p className="hint">This is within 24 hours, so it shows on Today.</p>
          ) : (
            <p className="hint">Otherwise it will show on Today 24 hours before it’s due.</p>
          )}
          {showPin ? <SwitchRow label="Add to Today list now" hint="Otherwise it will show on Today 24 hours before it’s due." on={pin} onChange={setPin} /> : null}
          <SwitchRow
            label="Show on Calendar"
            hint="On for a new chore. A one-time or picked day shows on that date either way."
            on={showOnCalendar}
            onChange={setShowOnCalendar}
          />
          {alertsSwitch ? (
            <SwitchRow label={CHORE_ALERTS_LABEL} hint={choreAlertsHint(alertsOn)} on={alertsOn} onChange={setAlertsOn} />
          ) : null}
        </div>
      ) : (
        <>
          <p className="hint">Appointments live on the calendar. If one is today, it sits at the top of Today until you mark it.</p>
          <SwitchRow
            label="Remind everyone"
            hint="A notice about 3 days before, and again about 24 hours before."
            on={remindEveryone}
            onChange={setRemindEveryone}
          />
        </>
      )}

      {ownerEdit && mode === 'task' && (!seed.date || seed.date >= localDate()) ? (
        <>
          <h3 className="block-label">Assign to</h3>
          <div className="chips">
            <button type="button" className={assigneeId === null ? 'chip on' : 'chip'} onClick={() => setAssigneeId(null)}>
              Anyone
            </button>
            {assignChoices.map((person) => (
              <button
                type="button"
                key={person.id}
                className={assigneeId === person.id ? 'chip on' : 'chip'}
                onClick={() => setAssigneeId(person.id)}
              >
                {person.name}
              </button>
            ))}
          </div>
          {repeats && seed.date ? (
            <>
              <div className="seg">
                <button type="button" className={scope === 'day' ? 'on' : ''} onClick={() => setScope('day')}>
                  Just this day
                </button>
                <button type="button" className={scope === 'always' ? 'on' : ''} onClick={() => setScope('always')}>
                  Every time
                </button>
              </div>
              <p className="hint">
                {scope === 'day'
                  ? 'Time, notes, and who does it change only this day. The title and animals change every time.'
                  : 'This becomes the usual chore, including who it is assigned to.'}
              </p>
            </>
          ) : (
            <p className="hint">This is who it is assigned to.</p>
          )}
        </>
      ) : null}

      <label className="field-wrap">
        <span>Note</span>
        <textarea className="field" rows={2} {...plainTextField} name="task-note" id="add-task-note" value={notes} onChange={(event) => setNotes(event.target.value)} />
      </label>
    </Sheet>
  )
}
