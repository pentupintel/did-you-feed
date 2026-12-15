import { useEffect, useState, useRef } from 'react'
import { formatClock, formatTime, localDate } from '../domain/dates'
import { assigneeLabel, occurrenceOf } from '../domain/assign'
import { holdTodayLists } from '../domain/gate'
import { buildToday, buildUpcoming, choreProgress, finishedTodayCompletions, horsePhrase, partialFedLabel, type OpenItem } from '../domain/schedule'
import {
  arrangeToday,
  dueKicker,
  dueProgress,
  missedActionLabel,
  splitDue,
  missedDateLabel,
  missedTitle,
  upcomingWhen,
  type MissedRow,
  type UpcomingRow,
} from '../domain/todayBoard'
import type { BarnEvent, Horse } from '../domain/types'
import { completionActorName, profileDisplayName, shownPersonName } from '../domain/ownerAccount'
import { useBarn } from '../state/BarnContext'
import { useAuthSession } from '../state/useAuthSession'
import { TrialNotice } from '../ui/billing'
import { canManageBarn } from '../domain/memberAccess'
import { NotePhoto } from '../ui/NotePhoto'
import { InstallBanner, InstallHelp } from '../ui/InstallApp'
import { onLowFeed, openLowFeeds, pullLowFeed, sendLowFeed, sendRoundBale, type LowFeedReport } from '../data/lowFeed'
import { readRoundBaleFields, roundBaleIsOpen, showsRoundBaleButton } from '../domain/roundBale'
import { RoundBaleSheet } from '../ui/RoundBaleSheet'
import { listWaterReminders, onWaterReminders, pullBarnWaterReminders, startWaterOn } from '../data/waterReminders'
import { canStartWaterOn } from '../domain/water'
import { focusRunningWater, WaterFilling } from '../ui/WaterFilling'
import { LowFeedChooser } from '../ui/LowFeedChooser'
import { gotFeedClock, gotFeedCompletionLine, gotFeedWhoLine, reportedAnimalNames } from '../domain/gotFeed'
import { isWaterFinishedLine } from '../domain/water'
import { feedingDoneText } from '../domain/waterChecked'
import { lowFeedKindFromTitle } from '../domain/lowFeedTask'
import { roundBaleNames } from '../domain/gotFeed'
import { rideHorses } from '../domain/rides'
import { LowFeedNotice } from '../ui/LowFeedNotice'
import { JournalNotes } from '../ui/JournalNotes'
import { chorePastureSpan, filterChoices, groupChoresForView, livePastures, oneCheckoffCovers, pastureNamesPhrase, type PastureFilter } from '../domain/pastures'
import { PastureFilterBar } from '../ui/PastureFilterBar'
import type { Pasture } from '../domain/types'

export function Today({
  onDone,
  onEdit,
  onUpcoming,
  onAdd,
  onEditEvent,
  onLogRide,
  onGotFeed,
}: {
  onDone: (item: OpenItem) => void
  onEdit: (item: OpenItem) => void
  onUpcoming: () => void
  onAdd: () => void
  onEditEvent: (id: string) => void
  onLogRide: () => void
  onGotFeed: (item?: OpenItem) => void
}) {
  const { snap, canWrite, saveTask, billingStatus, billingReady, billingHasRow, billingPeriodEnd, linkPending, features } = useBarn()
  const [pastureFilter, setPastureFilter] = useState<PastureFilter>('all')
  const [askingBale, setAskingBale] = useState(false)
  if (!snap) return null
  const roundBaleOn = showsRoundBaleButton(snap.settings.roundBaleButton)
  const roundBaleFields = readRoundBaleFields(snap.settings.roundBaleFields)
  const pastureList = livePastures(snap.pastures)
  const pastureView = features.pastures && pastureList.length > 0
  const liveAnimals = snap.horses.filter((horse) => !horse.deletedAt && !horse.archived)
  const pastureChoices = pastureView ? filterChoices(pastureList, liveAnimals) : []
  const grouping: PastureGrouping | null = pastureView
    ? { pastures: snap.pastures ?? [], filter: pastureChoices.some((choice) => choice.key === pastureFilter) ? pastureFilter : 'all' }
    : null
  const now = new Date()
  const today = localDate(now)
  const lists = buildToday(snap, now)
  const board = arrangeToday(lists)
  const dueSplit = splitDue(board.due, new Date())
  const [missedOpen, setMissedOpen] = useState(false)
  const upcomingCount = buildUpcoming(snap, now).length
  const doneToday = finishedTodayCompletions({
    completions: snap.completions,
    tasks: snap.tasks,
    horses: snap.horses,
    feedings: snap.animalFeedings,
    today,
  })
  const session = useAuthSession()
  const [installHelp, setInstallHelp] = useState(false)
  const [reportingFeed, setReportingFeed] = useState(false)
  const [waterRows, setWaterRows] = useState(() => listWaterReminders())
  const [lowFeeds, setLowFeeds] = useState<LowFeedReport[]>(() => openLowFeeds())
  const [addFloats, setAddFloats] = useState(false)
  const headingRef = useRef<HTMLDivElement>(null)
  useEffect(() => onLowFeed(() => setLowFeeds(openLowFeeds())), [])
  useEffect(() => onWaterReminders(() => setWaterRows(listWaterReminders())), [])
  useEffect(() => {
    const node = headingRef.current
    if (!node || !canWrite) return
    const root = node.closest('.screen')
    const observer = new IntersectionObserver(
      ([entry]) => setAddFloats(entry ? !entry.isIntersecting : false),
      { root: root instanceof Element ? root : null, threshold: 0 },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [canWrite])
  useEffect(() => {
    const barnId = snap.settings.barnId
    if (!barnId) return
    void pullLowFeed(barnId)
    void pullBarnWaterReminders(barnId)
  }, [snap.settings.barnId])
  const waterRunning = !canStartWaterOn(
    waterRows.filter((row) => !snap.settings.barnId || row.barnId === snap.settings.barnId),
    snap.settings.barnId ?? '',
  )
  const waiting = holdTodayLists({
    linkPending,
    taskCount: snap.tasks.filter((task) => !task.deletedAt).length,
  })

  return (
    <div className={canWrite ? 'screen has-add' : 'screen'}>
      <header className="today-head">
        <div className="today-heading">
          <div className="today-heading-copy" ref={headingRef}>
            <h1>Today</h1>
            <p className="today-date">{snap.settings.barnName.trim() ? `${snap.settings.barnName.trim()} · ${longDate(today)}` : longDate(today)}</p>
          </div>
          {canWrite ? (
            <button
              type="button"
              className={addFloats ? 'today-add is-floating' : 'today-add'}
              aria-label="Add a task"
              onClick={onAdd}
            >
              +
            </button>
          ) : null}
        </div>
        {canWrite ? (
          <div className={roundBaleOn ? 'today-actions has-four' : 'today-actions'}>
            {rideHorses(snap.horses).length > 0 ? (
              <button type="button" className="today-action ride-today" onClick={onLogRide}>
                <RiderMark />
                <span>Log a ride</span>
              </button>
            ) : null}
            <button type="button" className="today-action feed-alert" onClick={() => setReportingFeed(true)}>
              <FeedScoop />
              <span>Low on feed</span>
            </button>
            {roundBaleOn ? (
              <button
                type="button"
                className="today-action round-bale"
                onClick={() => {
                  // Nothing named yet, or already open: no sheet, exactly like Low on feed.
                  if (roundBaleFields.length === 0 || roundBaleIsOpen(snap.tasks, snap.completions)) {
                    void sendRoundBale({ snap, saveTask })
                    return
                  }
                  setAskingBale(true)
                }}
              >
                <RoundBaleMark />
                <span>Need round bale</span>
              </button>
            ) : null}
            <button
              type="button"
              className={waterRunning ? 'today-action water-on is-running' : 'today-action water-on'}
              onClick={() => {
                if (!waterRunning) {
                  const barnId = snap.settings.barnId
                  const userId = session.userId
                  if (!barnId || !userId) return
                  const startedBy =
                    completionActorName({
                      members: snap.members ?? [],
                      userId,
                      peopleName: snap.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
                      settingsName: snap.settings.ownerName,
                      username: session.username,
                      sessionName: session.name,
                    }) || 'Someone'
                  startWaterOn({ barnId, userId, date: today, now: new Date(), startedBy })
                  return
                }
                focusRunningWater()
              }}
            >
              <WaterDrop />
              <span>{waterRunning ? 'Running…' : 'Water on'}</span>
            </button>
          </div>
        ) : null}
        {askingBale && canWrite ? (
          <RoundBaleSheet
            fields={roundBaleFields}
            onCancel={() => setAskingBale(false)}
            onSend={(answers) => {
              setAskingBale(false)
              void sendRoundBale({ snap, saveTask, answers })
            }}
          />
        ) : null}
        {reportingFeed && canWrite ? (
          <LowFeedChooser
            snap={snap}
            onCancel={() => setReportingFeed(false)}
            onConfirm={(kind, picks) => {
              setReportingFeed(false)
              void sendLowFeed({ snap, kind, picks, saveTask })
            }}
          />
        ) : null}
        {billingReady && snap.settings.barnId ? (
          <TrialNotice
            owner={canManageBarn(snap.settings.role)}
            barnId={snap.settings.barnId}
            hasRow={billingHasRow}
            status={billingStatus}
            currentPeriodEnd={billingPeriodEnd}
          />
        ) : null}
        <WaterFilling />
        {lowFeeds.length > 0 ? (
          <LowFeedNotice reports={lowFeeds} lines={snap.feedLines ?? []} onGotFeed={() => onGotFeed()} />
        ) : null}
        {waiting ? null : (
          <button type="button" className="upcoming-btn" onClick={onUpcoming}>
            Upcoming
            {upcomingCount > 0 ? <span className="count">{upcomingCount}</span> : null}
          </button>
        )}
      </header>
      {waiting ? (
        <div className="today-hold" aria-busy="true">
          <i />
          <i />
          <i />
        </div>
      ) : null}

      {waiting || !pastureView ? null : (
        <PastureFilterBar choices={pastureChoices} value={grouping?.filter ?? 'all'} onChange={setPastureFilter} />
      )}
      {waiting ? null : (
        <DueToday
          label="Needs doing now"
          grouping={grouping}
          items={dueSplit.now}
          doneCount={doneToday.length}
          today={today}
          horses={snap.horses}
          onDone={onDone}
          onEdit={onEdit}
          reports={lowFeeds}
        />
      )}
      {waiting || dueSplit.later.length === 0 ? null : (
        <DueToday
          label="Later today"
          grouping={grouping}
          items={dueSplit.later}
          doneCount={0}
          today={today}
          horses={snap.horses}
          onDone={onDone}
          onEdit={onEdit}
          reports={lowFeeds}
        />
      )}

      <InstallBanner onShow={() => setInstallHelp(true)} />
      {installHelp ? <InstallHelp onClose={() => setInstallHelp(false)} /> : null}

      {waiting ? null : <DoneBlock today={today} rows={doneToday} />}

      {waiting || board.missed.length === 0 ? null : (
        <section className="upcoming-block">
          <button type="button" className="care-fold" aria-expanded={missedOpen} onClick={() => setMissedOpen((open) => !open)}>
            <span aria-hidden="true">{missedOpen ? '▾' : '▸'}</span>
            Missed
          </button>
          {missedOpen ? (
            <div className="stack">
              {board.missed.map((row) => (
                <MissedStrip key={missedKey(row)} row={row} today={today} horses={snap.horses} onEditEvent={onEditEvent} onGotFeed={onGotFeed} reports={lowFeeds} />
              ))}
            </div>
          ) : null}
        </section>
      )}

      {waiting || board.upcoming.length === 0 ? null : (
        <section className="upcoming-block">
          <h2 className="group-label">Coming up</h2>
          <div className="stack">
            {board.upcoming.map((row) => (
              <UpcomingRowView key={upcomingKey(row)} row={row} horses={snap.horses} onEdit={onEdit} onEditEvent={onEditEvent} />
            ))}
          </div>
        </section>
      )}

      {!waiting && canWrite ? (
        <button type="button" className="add-task" onClick={onAdd}>
          + Add task
        </button>
      ) : null}

      {waiting ? null : <JournalNotes date={today} />}
    </div>
  )
}

function RoundBaleMark() {
  return (
    <svg className="today-action-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="12" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
    </svg>
  )
}

function RiderMark() {
  const [missing, setMissing] = useState(false)
  if (missing) {
    return (
      <svg className="today-action-icon" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="16" cy="5" r="2" fill="currentColor" />
        <path d="M7 19l3.2-5.2 2.2 1.6 2.4-.8-1.6-3.4-2.8.8-1.8 2.6-2.6.6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
    )
  }
  return <img src="/icons/rider.png" alt="" className="today-action-icon" onError={() => setMissing(true)} />
}

function FeedScoop() {
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    const probe = new Image()
    probe.onload = () => setMissing(false)
    probe.onerror = () => setMissing(true)
    probe.src = '/icons/scoop.png'
  }, [])
  if (missing) {
    return (
      <svg className="today-action-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 11c0 4 3.2 7 8 7s8-3 8-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M7 11h10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M18 9.2 21 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    )
  }
  return <span className="today-action-icon today-scoop" aria-hidden="true" />
}

function WaterDrop() {
  return (
    <svg className="today-action-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3.2c2.8 3.6 6 6.6 6 10.2a6 6 0 0 1-12 0c0-3.6 3.2-6.6 6-10.2z" fill="currentColor" />
    </svg>
  )
}

function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
}

function missedKey(row: MissedRow): string {
  return row.kind === 'task' ? `${row.item.task.id}:${row.item.date}` : `event:${row.event.id}`
}

function upcomingKey(row: UpcomingRow): string {
  return row.kind === 'task' ? `${row.item.task.id}:${row.item.date}` : `event:${row.event.id}`
}

function MissedStrip({
  row,
  today,
  horses,
  reports,
  onEditEvent,
  onGotFeed,
}: {
  row: MissedRow
  today: string
  horses: Horse[]
  reports: LowFeedReport[]
  onEditEvent: (id: string) => void
  onGotFeed: (item?: OpenItem) => void
}) {
  const { canWrite, complete, setAttended } = useBarn()
  if (row.kind === 'event') return <MissedEvent event={row.event} canWrite={canWrite} onDone={() => void setAttended(row.event.id, true)} onEdit={onEditEvent} />
  const item = row.item
  const title = missedTitle(item.task.title, item.date, today)
  const action = missedActionLabel(item.task.kind)
  const kind = lowFeedKindFromTitle(item.task.title)
  const reported = kind ? reportedAnimalNames(reports, horses, kind) : []
  const names = kind === 'round_bale' ? roundBaleNames(item.task.notes) : reported.length > 0 ? reported.join(', ') : horsePhrase(item.openHorseIds, horses, item.task.horseIds.length === 0)
  return (
    <article className="missed-strip">
      <span className="missed-bang" aria-hidden="true">!</span>
      <div className="missed-copy">
        <p className="missed-kicker">{missedDateLabel(item.date)}</p>
        <h2 className="missed-title">{title}</h2>
        <p className="missed-meta">{names}</p>
      </div>
      {canWrite ? (
        <button
          type="button"
          className="missed-mark"
          onClick={() => {
            if (kind) onGotFeed(item)
            else {
              void complete(item.task.id, item.date, {
                horseIds: item.openHorseIds.includes('*') ? ['*'] : item.openHorseIds,
                waterFilled: false,
                stallsCleaned: false,
                chips: [],
                note: '',
              })
            }
          }}
        >
          {action}
        </button>
      ) : null}
    </article>
  )
}

function MissedEvent({
  event,
  canWrite,
  onDone,
  onEdit,
}: {
  event: BarnEvent
  canWrite: boolean
  onDone: () => void
  onEdit: (id: string) => void
}) {
  const body = (
    <>
      <span className="missed-bang" aria-hidden="true">!</span>
      <div className="missed-copy">
        <p className="missed-kicker">{missedDateLabel(event.date)}</p>
        <h2 className="missed-title">{event.title}</h2>
      </div>
    </>
  )
  if (!canWrite) return <div className="missed-strip">{body}</div>
  return (
    <article className="missed-strip">
      <button type="button" className="missed-open" onClick={() => onEdit(event.id)}>
        {body}
      </button>
      <button type="button" className="missed-mark" onClick={onDone}>
        Mark done
      </button>
    </article>
  )
}

interface PastureGrouping {
  pastures: Pasture[]
  filter: PastureFilter
}

function DueToday({
  label,
  grouping,
  items,
  doneCount,
  today,
  horses,
  onDone,
  onEdit,
  reports,
}: {
  label: string
  grouping?: PastureGrouping | null
  items: OpenItem[]
  doneCount: number
  today: string
  horses: Horse[]
  onDone: (item: OpenItem) => void
  onEdit: (item: OpenItem) => void
  reports: LowFeedReport[]
}) {
  const progress = dueProgress(items.length, doneCount)
  const groups = grouping ? groupChoresForView(items, horses, grouping.pastures, grouping.filter) : null
  const shown = groups ? new Set(groups.flatMap((group) => group.rows.map((row) => row.task.id + ':' + row.date))).size : items.length
  const filtered = Boolean(grouping && grouping.filter !== 'all')
  return (
    <section className="due-today" aria-label="Due today">
      <div className="due-head">
        <p className="due-kicker">{label}</p>
        <p className="due-count">
          {filtered ? `${shown} shown · ${items.length} left` : `${items.length} left · ${doneCount} done`}
        </p>
      </div>
      <div className="due-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
        <span style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>
      {items.length === 0 ? <p className="due-empty">All done for today ✓</p> : null}
      {groups ? (
        <>
          {groups.length === 0 && items.length > 0 ? <p className="due-empty">Nothing left here.</p> : null}
          {groups.map((group) => (
            <div key={group.key} className="pasture-group">
              <h3 className="pasture-head">{group.label}</h3>
              <div className="stack">
                {group.rows.map((item) => (
                  <DueCard key={`${group.key}:${item.task.id}:${item.date}`} item={item} items={items} today={today} horses={horses} pastures={grouping?.pastures} reports={reports} onDone={onDone} onEdit={onEdit} />
                ))}
              </div>
            </div>
          ))}
        </>
      ) : (
        <div className="stack">
          {items.map((item) => (
            <DueCard key={`${item.task.id}:${item.date}`} item={item} items={items} today={today} horses={horses} reports={reports} onDone={onDone} onEdit={onEdit} />
          ))}
        </div>
      )}
    </section>
  )
}

function DueCard({
  item,
  items,
  today,
  horses,
  pastures,
  reports,
  onDone,
  onEdit,
}: {
  item: OpenItem
  items: OpenItem[]
  today: string
  horses: Horse[]
  /** Set only when Today is grouped by pasture. */
  pastures?: Pasture[]
  reports: LowFeedReport[]
  onDone: (item: OpenItem) => void
  onEdit: (item: OpenItem) => void
}) {
  const { canWrite, snap } = useBarn()
  const view = occurrenceOf(item.task, item.date, snap?.assignments)
  const kind = lowFeedKindFromTitle(item.task.title)
  const reported = kind ? reportedAnimalNames(reports, horses, kind) : []
  const span = pastures ? chorePastureSpan(item, horses, pastures) : []
  const spread = span.length > 1
  const names =
    kind === 'round_bale'
      ? roundBaleNames(item.task.notes)
      : reported.length > 0
      ? reported.join(', ')
      : spread
        ? pastureNamesPhrase(span)
        : horsePhrase(item.openHorseIds, horses, item.task.horseIds.length === 0)
  const partial = partialFedLabel(
    choreProgress(item.task, horses, snap?.completions ?? [], item.date, snap?.animalFeedings ?? []),
    item.task.kind,
  )
  const who = assigneeLabel(view.personId, view.assigneeName)
  const kicker = dueKicker(item, items, new Date())
  const next = kicker === 'Next up'
  const className = next ? 'due-card due-next' : 'due-card'
  const body = (
    <div className="due-card-top">
      <span className="due-check" aria-hidden="true" />
      <div className="card-copy">
        {kicker ? <p className="next-kicker">{kicker}</p> : null}
        <div className={next ? 'due-title next' : 'due-title'}>{item.task.title}</div>
        <p className={next ? 'due-meta next' : 'due-meta'}>
          Due <strong>{formatTime(view.time)}</strong> · {names}
          {who ? ` · ${who}` : ''}
          {partial ? ` · ${partial}` : ''}
          {item.task.kind === 'med' && item.task.dose?.trim() ? ` · ${item.task.dose.trim()}` : ''}
        </p>
        {spread ? <p className="due-covers">{oneCheckoffCovers(span)}</p> : null}
        {item.med ? <span className="tag med">Day {item.med.day} of {item.med.total}</span> : null}
      </div>
    </div>
  )
  return (
    <div className={className}>
      {canWrite ? (
        <button type="button" className="card-main" onClick={() => onDone(item)}>
          {body}
        </button>
      ) : (
        body
      )}
      {canWrite ? (
        <button type="button" className="card-edit" onClick={() => onEdit(item)}>
          Edit
        </button>
      ) : null}
      <span className="sr-only">{today}</span>
    </div>
  )
}

function UpcomingRowView({
  row,
  horses,
  onEdit,
  onEditEvent,
}: {
  row: UpcomingRow
  horses: Horse[]
  onEdit: (item: OpenItem) => void
  onEditEvent: (id: string) => void
}) {
  const { canWrite } = useBarn()
  if (row.kind === 'event') {
    const event = row.event
    const body = (
      <>
        <span>{event.title}</span>
        <span>{upcomingWhen(event.date, event.time)}</span>
      </>
    )
    if (!canWrite) return <div className="soon-row">{body}</div>
    return (
      <button type="button" className="soon-row" onClick={() => onEditEvent(event.id)}>
        {body}
      </button>
    )
  }
  const item = row.item
  const names = horsePhrase(item.openHorseIds, horses, item.task.horseIds.length === 0)
  const body = (
    <>
      <span>
        {item.task.title}
        <small>{names}</small>
      </span>
      <span>{upcomingWhen(item.date, item.task.time)}</span>
    </>
  )
  if (!canWrite) return <div className="soon-row">{body}</div>
  return (
    <button type="button" className="soon-row" onClick={() => onEdit(item)}>
      {body}
    </button>
  )
}

function DoneBlock({ today, rows }: { today: string; rows: { id: string; titleSnapshot: string; horseNamesSnapshot: string[]; personNameSnapshot: string | null; createdAt: string; updatedAt?: string | null; waterFilled: boolean; stallsCleaned: boolean; waterChecked?: boolean; chips: string[]; note: string; photoPath?: string | null; photoDataUrl?: string | null }[] }) {
  const { snap, canWrite, undoCompletion } = useBarn()
  const session = useAuthSession()
  if (rows.length === 0 || !snap) return null
  const display = profileDisplayName({
    peopleName: snap.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
    settingsName: snap.settings.ownerName,
    username: session.username,
  })
  return (
    <section>
      <h2 className="group-label">Done today ({rows.length})</h2>
      <div className="stack">
        {rows.map((item) => {
          const who = shownPersonName(item.personNameSnapshot, display, session.username)
          const waterLine = isWaterFinishedLine(item.note) ? item.note.trim() : null
          const got = gotFeedCompletionLine({
            title: item.titleSnapshot,
            animals: item.horseNamesSnapshot,
            feeds: [...item.chips, item.note].map((feed) => feed.trim()).filter(Boolean),
            who,
            when: formatClock(gotFeedClock(item.createdAt, item.updatedAt)),
          })
          const gotWho = got ? gotFeedWhoLine(who, formatClock(gotFeedClock(item.createdAt, item.updatedAt))) : null
          const checkedLine = feedingDoneText({
            title: item.titleSnapshot,
            who,
            when: formatClock(item.createdAt),
            waterChecked: Boolean(item.waterChecked),
          })
          return (
          <div key={item.id} className="done-today">
            <span className="done-check" aria-hidden="true">✓</span>
            <div className="done-copy">
              <div className="done-title">{waterLine ?? got ?? item.titleSnapshot}</div>
              {waterLine || got || item.chips.length === 0 ? null : <span className="note-pill">{item.chips.join(' · ')}</span>}
              {!waterLine && !got && item.note ? <p className="done-note">{item.note}</p> : null}
              {checkedLine ? <p className="done-note">{checkedLine}</p> : null}
              {item.waterFilled || item.stallsCleaned ? (
                <p className="done-note">
                  {item.waterFilled ? 'Water filled' : ''}
                  {item.waterFilled && item.stallsCleaned ? ' · ' : ''}
                  {item.stallsCleaned ? 'Stalls cleaned' : ''}
                </p>
              ) : null}
              <NotePhoto photoPath={item.photoPath} photoDataUrl={item.photoDataUrl} />
              {canWrite ? (
                <button type="button" className="btn-quiet undo" onClick={() => void undoCompletion(item.id)}>
                  Undo check-off
                </button>
              ) : null}
            </div>
            {gotWho ? (
              <p className="done-who">{gotWho}</p>
            ) : waterLine ? null : (
              <p className="done-who">
                {who} · {formatClock(item.createdAt)}
              </p>
            )}
            <span className="sr-only">{today}</span>
          </div>
          )
        })}
      </div>
    </section>
  )
}
