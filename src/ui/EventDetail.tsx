import type { BarnEvent, Horse } from '../domain/types'
import { formatTime } from '../domain/dates'
import { BackButton } from './chrome'

export function EventDetail({
  event,
  horses,
  onBack,
  onEdit,
  onAttended,
}: {
  event: BarnEvent
  horses: Horse[]
  onBack: () => void
  onEdit: () => void
  onAttended: (attended: boolean) => void
}) {
  const names = event.horseIds
    .map((id) => horses.find((horse) => horse.id === id)?.name)
    .filter((name): name is string => Boolean(name))
  return (
    <div className="screen care-card" role="dialog" aria-modal="true" aria-label={event.title}>
      <BackButton label="Back" onClick={onBack} />
      <header className="page-head">
        <div>
          <h1>{event.title}</h1>
          <p className="hint">
            {event.date}
            {event.time ? ` · ${formatTime(event.time)}` : ' · Anytime'}
          </p>
        </div>
      </header>
      {names.length > 0 ? <p className="care-notes">{names.join(', ')}</p> : <p className="hint">Whole barn</p>}
      {event.notes?.trim() ? (
        <>
          <h2 className="section-label">Notes</h2>
          <p className="care-notes">{event.notes}</p>
        </>
      ) : (
        <p className="hint">No extra notes.</p>
      )}
      <button type="button" className="btn-clay" onClick={() => onAttended(!event.attended)}>
        {event.attended ? 'Undo attended' : 'Mark attended'}
      </button>
      <button type="button" className="btn-quiet" onClick={onEdit}>
        Edit
      </button>
    </div>
  )
}
