import { useState } from 'react'
import { useAuthSession } from '../state/useAuthSession'
import { addDays, formatAppointmentHeading, formatClock, formatCompactDate, formatLong, formatMonthTitle, formatTime, localDate, pad, WEEKDAY_LABELS } from '../domain/dates'
import { assigneeLabel, occurrenceOf } from '../domain/assign'
import { ridesForHorses, ridesOnDate, rideMinutesLabel, rideRiderLabel, rideTypeLabel } from '../domain/rides'
import { canEditRide } from '../domain/rides'
import { choresOnDate, eventsOnDate, horsePhrase, itemFor, medMark } from '../domain/schedule'
import { appointmentAccessibleName, calendarDayBoard, calendarWhere, dayMarks, groupUpcomingAppointments, weekDates, weekHeading, type CalendarChoreRow, type CalendarView } from '../domain/calendarMarks'
import { EVENT_LABEL, type BarnEvent, type Snapshot } from '../domain/types'
import { gotFeedClock, gotFeedCompletionLine, reportedAnimalNames } from '../domain/gotFeed'
import { isWaterFinishedLine } from '../domain/water'
import { feedingDoneText } from '../domain/waterChecked'
import { openLowFeeds } from '../data/lowFeed'
import { lowFeedKindFromTitle } from '../domain/lowFeedTask'
import { memberDisplayName, profileDisplayName, shownPersonName } from '../domain/ownerAccount'
import { useBarn } from '../state/BarnContext'
import { BackButton } from '../ui/chrome'
import { JournalNotes } from '../ui/JournalNotes'
import { NotePhoto } from '../ui/NotePhoto'
import type { OpenItem } from '../domain/schedule'
import type { Ride } from '../domain/types'

export function CalendarScreen({
  selected,
  onOpenDay,
  onOpenTask,
  onOpenEvent,
  onOpenRide,
  onAdd,
}: {
  selected: string | null
  onOpenDay: (date: string) => void
  onOpenTask: (item: OpenItem) => void
  onOpenEvent: (id: string) => void
  onOpenRide: (rideId: string, date: string) => void
  onAdd: () => void
}) {
  const { snap, canWrite } = useBarn()
  const today = localDate()
  const [view, setView] = useState<CalendarView>('month')
  const [dayCursor, setDayCursor] = useState(today)
  const [appointmentsOpen, setAppointmentsOpen] = useState(false)
  const [cursor, setCursor] = useState(() => {
    const now = new Date()
    return { year: now.getFullYear(), month: now.getMonth() }
  })
  if (!snap) return null
  const first = new Date(cursor.year, cursor.month, 1).getDay()
  const count = new Date(cursor.year, cursor.month + 1, 0).getDate()
  const cells: Array<string | null> = []
  for (let i = 0; i < first; i++) cells.push(null)
  for (let day = 1; day <= count; day++) {
    cells.push(`${cursor.year}-${pad(cursor.month + 1)}-${pad(day)}`)
  }
  const now = new Date()
  const barnName = snap.settings.barnName.trim()
  const week = weekHeading(today)

  function shift(delta: number) {
    const next = new Date(cursor.year, cursor.month + delta, 1)
    setCursor({ year: next.getFullYear(), month: next.getMonth() })
  }

  function openRow(row: CalendarChoreRow) {
    if (row.item && canWrite) onOpenTask(row.item)
    else onOpenDay(row.date)
  }

  return (
    <div className="screen calendar-screen">
      <BackButton label="Today" onClick={() => { location.hash = '#/today' }} />
      <header className="today-head">
        <div className="today-heading">
          <div className="today-heading-copy">
            {barnName ? <p className="cal-kicker">{barnName}</p> : null}
            <h1>Calendar</h1>
          </div>
          {canWrite ? (
            <button type="button" className="today-add" aria-label="Add a task" onClick={onAdd}>
              +
            </button>
          ) : null}
        </div>
      </header>
      <div className="cal-seg" role="tablist" aria-label="Calendar view">
        {(['month', 'week', 'day'] as const).map((choice) => (
          <button
            key={choice}
            type="button"
            role="tab"
            aria-selected={view === choice}
            className={view === choice ? 'on' : undefined}
            onClick={() => setView(choice)}
          >
            {choice === 'month' ? 'Month' : choice === 'week' ? 'Week' : 'Day'}
          </button>
        ))}
      </div>
      {view === 'month' ? (
        <section className="cal-card">
          <div className="cal-nav">
            <button type="button" className="cal-pill" onClick={() => shift(-1)} aria-label="Previous month">Previous</button>
            <strong>{formatMonthTitle(cursor.year, cursor.month)}</strong>
            <button type="button" className="cal-pill" onClick={() => shift(1)} aria-label="Next month">Next</button>
          </div>
          <div className="cal-grid">
            {WEEKDAY_LABELS.map((label) => (
              <div key={label} className="cal-dow">{label}</div>
            ))}
            {cells.map((date, index) => date ? (
              <DayCell key={date} date={date} today={today} selected={selected} snap={snap} onOpenDay={onOpenDay} />
            ) : (
              <div key={`blank-${index}`} className="cal-day blank" />
            ))}
          </div>
          <div className="legend">
            <p className="legend-line">
              <span><i className="mark mark-feed" /> Feeding</span>
              <span><i className="mark mark-task" /> Task</span>
              <span><i className="mark mark-visit" /> Appointment</span>
            </p>
            <p className="legend-line">
              <span><i className="legend-fill open" /> Open tasks</span>
              <span><i className="legend-fill done" /> Day complete</span>
            </p>
          </div>
        </section>
      ) : null}
      {view === 'week' ? (
        <div className="week-list">
          <h2 className="cal-block-title">{week.title}</h2>
          <p className="cal-subline">{week.range}</p>
          {weekDates(today).map((date) => (
            <WeekDay
              key={date}
              date={date}
              today={today}
              now={now}
              snap={snap}
              canWrite={canWrite}
              onOpenDayView={() => { setDayCursor(date); setView('day') }}
              onOpenRow={openRow}
              onOpenRide={onOpenRide}
            />
          ))}
        </div>
      ) : null}
      {view === 'day' ? (
        <DayBoard
          date={dayCursor}
          today={today}
          now={now}
          snap={snap}
          canWrite={canWrite}
          onPrevious={() => setDayCursor(addDays(dayCursor, -1))}
          onNext={() => setDayCursor(addDays(dayCursor, 1))}
          onOpenRow={openRow}
          onOpenEvent={onOpenEvent}
          onOpenRide={onOpenRide}
        />
      ) : null}
      {view === 'day' ? null : (
        <AppointmentsCard
          snap={snap}
          today={today}
          open={appointmentsOpen}
          onToggle={() => setAppointmentsOpen((value) => !value)}
          onOpenEvent={onOpenEvent}
        />
      )}
    </div>
  )
}

function DayCell({
  date,
  today,
  selected,
  snap,
  onOpenDay,
}: {
  date: string
  today: string
  selected: string | null
  snap: Snapshot
  onOpenDay: (date: string) => void
}) {
  const marks = dayMarks(snap, date, today)
  const past = date < today
  const numberClass = past && marks.care === 'open' ? 'is-open' : past && marks.care === 'done' ? 'is-done' : ''
  const rides = ridesOnDate(ridesForHorses(snap.rides ?? [], snap.horses), date)
  return (
    <button
      type="button"
      className={['cal-day', date === today ? 'is-today' : '', date === selected ? 'is-picked' : ''].filter(Boolean).join(' ')}
      aria-label={formatCompactDate(date)}
      aria-pressed={date === selected}
      onClick={() => onOpenDay(date)}
    >
      <span className={numberClass ? `cal-num ${numberClass}` : 'cal-num'}>{Number(date.slice(-2))}</span>
      <span className="cal-dots">
        {marks.shapes.map((shape) => (
          <i key={shape} className={`mark mark-${shape}`} />
        ))}
        {rides.length > 0 ? <RideMark /> : null}
      </span>
    </button>
  )
}

function RideMark() {
  return (
    <svg className="ride-mark" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2.2 2.4V5.2a3.8 3.8 0 0 0 7.6 0V2.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

function WeekDay({
  date,
  today,
  now,
  snap,
  canWrite,
  onOpenDayView,
  onOpenRow,
  onOpenRide,
}: {
  date: string
  today: string
  now: Date
  snap: Snapshot
  canWrite: boolean
  onOpenDayView: () => void
  onOpenRow: (row: CalendarChoreRow) => void
  onOpenRide: (rideId: string, date: string) => void
}) {
  const board = calendarDayBoard(snap, date, now)
  const rows = [...board.missed, ...board.due, ...board.done]
  const rides = ridesOnDate(ridesForHorses(snap.rides ?? [], snap.horses), date)
  return (
    <section className="cal-card cal-day-card">
      <header>
        <h3 className="cal-card-title">{date === today ? `${formatCompactDate(date)} · Today` : formatCompactDate(date)}</h3>
        <button type="button" className="cal-pill" onClick={onOpenDayView}>Day view</button>
      </header>
      {rows.map((row) => (
        <ChoreRow key={row.key} row={row} onOpen={() => onOpenRow(row)} />
      ))}
      {rides.map((ride) => (
        <RideRow key={ride.id} ride={ride} snap={snap} canWrite={canWrite} onOpen={() => onOpenRide(ride.id, date)} />
      ))}
    </section>
  )
}

function DayBoard({
  date,
  today,
  now,
  snap,
  canWrite,
  onPrevious,
  onNext,
  onOpenRow,
  onOpenEvent,
  onOpenRide,
}: {
  date: string
  today: string
  now: Date
  snap: Snapshot
  canWrite: boolean
  onPrevious: () => void
  onNext: () => void
  onOpenRow: (row: CalendarChoreRow) => void
  onOpenEvent: (id: string) => void
  onOpenRide: (rideId: string, date: string) => void
}) {
  const board = calendarDayBoard(snap, date, now, true)
  const events = eventsOnDate(snap, date)
  const rides = ridesOnDate(ridesForHorses(snap.rides ?? [], snap.horses), date)
  return (
    <div>
      <div className="cal-nav">
        <button type="button" className="cal-pill" aria-label="Previous day" onClick={onPrevious}>Previous</button>
        <strong>{formatCompactDate(date)}</strong>
        <button type="button" className="cal-pill" aria-label="Next day" onClick={onNext}>Next</button>
      </div>
      {date === today ? <p className="cal-today-chip">Today</p> : null}
      {board.missed.length > 0 ? (
        <DaySection title={`Missed (${board.missed.length})`} rows={board.missed} onOpenRow={onOpenRow} />
      ) : null}
      <DaySection title={`Due (${board.due.length})`} rows={board.due} onOpenRow={onOpenRow} />
      <DaySection title={`Done (${board.done.length})`} rows={board.done} onOpenRow={onOpenRow} />
      {events.length > 0 ? (
        <section>
          <h2 className="cal-block-title">Appointments ({events.length})</h2>
          <div className="cal-card cal-day-card">
            {events.map((event) => (
              <AppointmentRow key={event.id} event={event} snap={snap} onOpen={() => onOpenEvent(event.id)} />
            ))}
          </div>
        </section>
      ) : null}
      {rides.length > 0 ? (
        <section>
          <h2 className="cal-block-title">Rides</h2>
          <div className="cal-card cal-day-card">
            {rides.map((ride) => (
              <RideRow key={ride.id} ride={ride} snap={snap} canWrite={canWrite} onOpen={() => onOpenRide(ride.id, date)} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

function DaySection({
  title,
  rows,
  onOpenRow,
}: {
  title: string
  rows: CalendarChoreRow[]
  onOpenRow: (row: CalendarChoreRow) => void
}) {
  return (
    <section>
      <h2 className="cal-block-title">{title}</h2>
      <div className="cal-card cal-day-card">
        {rows.length === 0 ? <p className="cal-empty">Nothing here.</p> : rows.map((row) => (
          <ChoreRow key={row.key} row={row} onOpen={() => onOpenRow(row)} />
        ))}
      </div>
    </section>
  )
}

function ChoreRow({ row, onOpen }: { row: CalendarChoreRow; onOpen: () => void }) {
  return (
    <button type="button" className="cal-row" onClick={onOpen}>
      <i className={`mark mark-${row.kind}`} />
      <span>
        <strong>{row.title}</strong>
        <small>{row.detail}</small>
      </span>
      {row.done ? <span className="cal-check" aria-hidden="true">✓</span> : null}
    </button>
  )
}

function AppointmentRow({ event, snap, onOpen }: { event: BarnEvent; snap: Snapshot; onOpen: () => void }) {
  return (
    <button type="button" className="cal-row" aria-label={appointmentAccessibleName(event)} onClick={onOpen}>
      <i className="mark mark-visit" />
      <span>
        <strong>{event.title}</strong>
        <small>{formatTime(event.time)} · Appointment · {calendarWhere({ horseIds: event.horseIds }, snap.horses, event.horseIds, event.notes)}</small>
      </span>
      {event.attended ? <span className="cal-check" aria-hidden="true">✓</span> : null}
    </button>
  )
}

function RideRow({
  ride,
  snap,
  canWrite,
  onOpen,
}: {
  ride: Ride
  snap: Snapshot
  canWrite: boolean
  onOpen: () => void
}) {
  const session = useAuthSession()
  const horse = snap.horses.find((item) => item.id === ride.horseId)?.name ?? 'Horse'
  const riderMember = (snap.members ?? []).find((item) => item.id === ride.riderMemberId)
  const rider = rideRiderLabel(ride, riderMember?.name ?? null)
  const detail = [rider, rideTypeLabel(ride), rideMinutesLabel(ride.minutes)].filter(Boolean).join(' · ')
  const editable = canWrite && canEditRide(ride, session.userId, snap.settings.role)
  return (
    <button type="button" className="cal-row" onClick={editable ? onOpen : undefined}>
      <RideMark />
      <span>
        <strong>{horse}</strong>
        <small>{detail || 'Ride logged'}</small>
      </span>
    </button>
  )
}

function AppointmentsCard({
  snap,
  today,
  open,
  onToggle,
  onOpenEvent,
}: {
  snap: Snapshot
  today: string
  open: boolean
  onToggle: () => void
  onOpenEvent: (id: string) => void
}) {
  const groups = groupUpcomingAppointments(snap.events, today)
  return (
    <section className="cal-card cal-appointments">
      <button type="button" className="cal-pill" aria-expanded={open} onClick={onToggle}>
        {open ? 'Hide Appointments' : 'Appointments'}
      </button>
      {open ? (
        <div>
          <h2 className="cal-block-title">Upcoming appointments</h2>
          {groups.length === 0 ? <p className="hint">No upcoming appointments.</p> : null}
          {groups.map((group) => (
            <div key={group.date}>
              <p className="cal-appt-date">{formatAppointmentHeading(group.date)}</p>
              {group.events.map((event) => (
                <AppointmentRow key={event.id} event={event} snap={snap} onOpen={() => onOpenEvent(event.id)} />
              ))}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  )
}

export function DayDetail({
  date,
  onBack,
  onDone,
  onAdd,
  onEditEvent,
  onEditTask,
  onEditRide,
}: {
  date: string
  onBack: () => void
  onDone: (item: OpenItem) => void
  onAdd: () => void
  onEditEvent: (id: string) => void
  onEditTask: (item: OpenItem) => void
  onEditRide: (rideId: string) => void
}) {
  const { snap, setAttended, canWrite } = useBarn()
  const session = useAuthSession()
  if (!snap) return null
  const display = profileDisplayName({
    peopleName: snap.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
    settingsName: snap.settings.ownerName,
    username: session.username,
  })
  const today = localDate()
  const events = eventsOnDate(snap, date)
  const tasks = choresOnDate(snap, date)
  const completions = snap.completions
    .filter((item) => !item.deletedAt && item.date === date)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const reports = openLowFeeds()

  return (
    <div className="screen">
      <BackButton label="Calendar" onClick={onBack} />
      <h1>{formatLong(date)}</h1>
      <p className="hint">
        {date > today ? 'Still ahead.' : date === today ? 'Today, as a record.' : 'What this day held.'}
      </p>

      <JournalNotes date={date} />

      <DayRides date={date} onEditRide={onEditRide} />

      {events.length > 0 ? (
        <section>
          <h2 className="section-label">Appointments</h2>
          <div className="stack">
            {events.map((event) => (
              <div key={event.id} className="clay day-card">
                {canWrite ? (
                  <button type="button" className="text-hit" onClick={() => onEditEvent(event.id)}>
                    <strong>
                      {formatTime(event.time)} · {EVENT_LABEL[event.type]}
                    </strong>
                    <span>{event.title}</span>
                    {event.notes ? <small>{event.notes}</small> : null}
                  </button>
                ) : (
                  <div className="text-hit">
                    <strong>
                      {formatTime(event.time)} · {EVENT_LABEL[event.type]}
                    </strong>
                    <span>{event.title}</span>
                    {event.notes ? <small>{event.notes}</small> : null}
                  </div>
                )}
                {canWrite ? (
                  <button
                    type="button"
                    className="btn-clay slim"
                    onClick={() => void setAttended(event.id, !event.attended)}
                  >
                    {event.attended ? 'Undo attended' : 'Mark attended'}
                  </button>
                ) : event.attended ? (
                  <small>Attended</small>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section>
        <h2 className="section-label">Chores</h2>
        {tasks.length === 0 ? <p className="hint">No chores on this day.</p> : null}
        <div className="stack">
          {tasks.map((task) => {
            const open = itemFor(task, date, snap.horses, snap.completions, snap.animalFeedings ?? [])
            const view = occurrenceOf(task, date, snap.assignments)
            const who = assigneeLabel(view.personId, view.assigneeName)
            const item: OpenItem = open ?? {
              task,
              date,
              at: new Date(`${date}T12:00:00`),
              openHorseIds: task.horseIds.length === 0 ? ['*'] : task.horseIds,
              when: 'today',
              med: medMark(task, date),
            }
            return (
              <div key={task.id} className="clay day-card">
                <button
                  type="button"
                  className="day-task"
                  onClick={() => (date <= today ? onDone(item) : undefined)}
                >
                  {formatTime(view.time)} · {task.title}
                  {who ? ` · ${who}` : ''}
                  {(() => {
                    const kind = lowFeedKindFromTitle(task.title)
                    const reported = kind ? reportedAnimalNames(reports, snap.horses, kind) : []
                    return reported.length > 0 ? ` · ${reported.join(', ')}` : ''
                  })()}
                </button>
                {canWrite ? (
                  <button type="button" className="card-edit" onClick={() => onEditTask(item)}>
                    Edit
                  </button>
                ) : null}
                <span>
                  {open
                    ? (() => {
                        const kind = lowFeedKindFromTitle(task.title)
                        const reported = kind ? reportedAnimalNames(reports, snap.horses, kind) : []
                        return reported.length > 0
                          ? reported.join(', ')
                          : horsePhrase(open.openHorseIds, snap.horses, task.horseIds.length === 0)
                      })()
                    : 'Checked off'}
                  {open?.med ? ` · Day ${open.med.day} of ${open.med.total}` : ''}
                  {task.kind === 'extra' ? ' · Extra' : ''}
                </span>
                {canWrite && open && date <= today ? (
                  <button type="button" className="btn-clay slim" onClick={() => onDone(open)}>
                    Mark done
                  </button>
                ) : null}
                {open && date > today ? <small>Scheduled</small> : null}
              </div>
            )
          })}
        </div>
      </section>

      {completions.length > 0 ? (
        <section>
          <h2 className="section-label">Checked off</h2>
          <div className="stack">
            {completions.map((item) => {
              const who = shownPersonName(item.personNameSnapshot, display, session.username)
              const waterLine = isWaterFinishedLine(item.note) ? item.note.trim() : null
              const got = gotFeedCompletionLine({
                title: item.titleSnapshot,
                animals: item.horseNamesSnapshot,
                feeds: [...item.chips, item.note].map((feed) => feed.trim()).filter(Boolean),
                who,
                when: formatClock(gotFeedClock(item.createdAt, item.updatedAt)),
              })
              const checkedLine = feedingDoneText({
                title: item.titleSnapshot,
                who,
                when: formatClock(item.createdAt),
                waterChecked: Boolean(item.waterChecked),
              })
              return (
              <div key={item.id} className="clay day-card">
                <strong>{waterLine ?? got ?? item.titleSnapshot}</strong>
                {got ? <p className="hint">{who} · {formatClock(gotFeedClock(item.createdAt, item.updatedAt))}</p> : null}
                {waterLine || got ? null : <span>{item.horseNamesSnapshot.join(', ')}</span>}
                <small>
                  {[
                    waterLine || got ? '' : who,
                    checkedLine ?? '',
                    item.waterFilled ? 'Water filled' : '',
                    item.stallsCleaned ? 'Stalls cleaned' : '',
                    item.doseLogged && item.medDay ? `Dose logged · day ${item.medDay} of ${item.medTotal}` : '',
                    got ? '' : item.chips.join(', '),
                    waterLine || got ? '' : item.note,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                <NotePhoto photoPath={item.photoPath} photoDataUrl={item.photoDataUrl} />
              </div>
              )
            })}
          </div>
        </section>
      ) : null}

      {canWrite ? (
        <div className="action-bar">
          <button type="button" className="btn-clay" onClick={onAdd}>
            Add to this day
          </button>
        </div>
      ) : null}
      {date < addDays(today, -7) ? (
        <p className="hint">Older than a week, so a miss no longer sits in Overdue. It stays here.</p>
      ) : null}
    </div>
  )
}

function DayRides({ date, onEditRide }: { date: string; onEditRide: (rideId: string) => void }) {
  const { snap, canWrite } = useBarn()
  const session = useAuthSession()
  if (!snap) return null
  const display = profileDisplayName({
    peopleName: snap.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
    settingsName: snap.settings.ownerName,
    username: session.username,
  })
  const rides = ridesOnDate(ridesForHorses(snap.rides ?? [], snap.horses), date)
  if (rides.length === 0) return null
  const members = snap.members ?? []
  const horses = snap.horses
  return (
    <section>
      <h2 className="section-label">Rides</h2>
      <div className="stack">
        {rides.map((ride) => {
          const horse = horses.find((item) => item.id === ride.horseId)?.name ?? 'Horse'
          const riderMember = members.find((item) => item.id === ride.riderMemberId)
          const rider = rideRiderLabel(
            ride,
            riderMember
              ? memberDisplayName({
                  memberName: riderMember.name,
                  role: riderMember.role,
                  peopleName: display,
                  settingsName: display,
                  username: session.username,
                })
              : null,
          )
          const detail = [rider, rideTypeLabel(ride), rideMinutesLabel(ride.minutes)].filter(Boolean).join(' · ')
          const editable = canWrite && canEditRide(ride, session.userId, snap.settings.role)
          return (
            <div key={ride.id} className="clay day-card">
              {editable ? (
                <button type="button" className="text-hit" onClick={() => onEditRide(ride.id)}>
                  <strong>{horse}</strong>
                  <span>{detail}</span>
                </button>
              ) : (
                <div className="text-hit">
                  <strong>{horse}</strong>
                  <span>{detail}</span>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
