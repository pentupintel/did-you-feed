import { useState } from 'react'
import { notesBlocks, stallField, turnoutField, CARE_CARD_ORDER } from '../domain/careCard'
import { feedingPlanMessage, feedingPlanSections } from '../domain/animalFeeding'
import { animalLabel } from '../domain/types'
import { feedDisplayText } from '../domain/feedMenu'
import type { AnimalGear, Horse, Snapshot } from '../domain/types'
import { AnimalGallery } from './AnimalGallery'
import { BackButton } from './chrome'
import { FeedShots } from './FeedShots'
import { GearSection } from './GearSection'
import { JournalNotes } from './JournalNotes'
import { vetTelHref } from '../data/animalPhoto'

export function CareCard({
  animal,
  snap,
  canEdit,
  canAddPhoto,
  planLoading = false,
  onBack,
  onEdit,
  onSaveGear,
}: {
  animal: Horse
  snap: Snapshot
  canEdit: boolean
  canAddPhoto: boolean
  planLoading?: boolean
  onBack: () => void
  onEdit: () => void
  onSaveGear: (row: AnimalGear) => void
}) {
  const [savedOpen, setSavedOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const notes = notesBlocks(animal)
  const lines = (snap.feedLines ?? []).filter((line) => line.horseId === animal.id && !line.deletedAt)
  const gear = (snap.animalGear ?? []).filter((row) => row.horseId === animal.id && !row.deletedAt)
  const plan = feedingPlanSections({
    animal,
    tasks: snap.tasks,
    lines: snap.feedLines ?? [],
    feedings: snap.animalFeedings ?? [],
    meals: snap.mealItems ?? [],
  })
  const planState = feedingPlanMessage(planLoading, plan.reduce((count, meal) => count + meal.lines.length, 0))
  const rides = (snap.rides ?? []).filter((ride) => ride.horseId === animal.id && !ride.deletedAt)
  const done = snap.completions.filter((row) => !row.deletedAt && row.horseIds.includes(animal.id)).slice(0, 8)
  const contacts = [
    { role: 'Vet', name: animal.vetName, phone: animal.vetPhone },
    { role: 'Farrier', name: animal.farrierName, phone: animal.farrierPhone },
    { role: 'Dentist', name: animal.dentistName, phone: animal.dentistPhone },
  ].filter((contact) => contact.name?.trim() || contact.phone?.trim())

  return (
    <div className="screen care-card">
      <BackButton label="Horses" onClick={onBack} />
      <p className="sr-only">{CARE_CARD_ORDER.join(' ')}</p>
      <header className="page-head">
        <div>
          <h1>{animal.name}</h1>
          <p className="hint">{animalLabel(animal)}</p>
        </div>
        {canEdit ? (
          <button type="button" className="btn-clay slim" onClick={onEdit}>
            Edit profile
          </button>
        ) : null}
      </header>
      <AnimalGallery animal={animal} canWrite={false} part="profile" />

      <section>
        <h2 className="section-label">Notes</h2>
        {notes.length === 0 ? <p className="hint">No notes yet.</p> : null}
        {notes.map((block) => (
          <div key={block.label}>
            <p className="note-label">{block.label}</p>
            <p className="care-notes">{block.text}</p>
          </div>
        ))}
      </section>

      <JournalNotes horseId={animal.id} showDate />

      <section>
        <h2 className="section-label">Feeding plan</h2>
        {planState === 'loading' ? <p className="hint">Loading…</p> : null}
        {planState === 'empty' ? <p className="hint">No instructions set for this meal.</p> : null}
        {planState === 'ready'
          ? plan.map((meal) => (
              <div key={meal.id} className="care-meal">
                <h3>{meal.title}</h3>
                {meal.lines.map((line) => (
                  <p key={line} className="care-notes">{line}</p>
                ))}
              </div>
            ))
          : null}
      </section>

      <section>
        <button type="button" className="care-fold" aria-expanded={savedOpen} onClick={() => setSavedOpen((open) => !open)}>
          <span aria-hidden="true">{savedOpen ? '▾' : '▸'}</span>
          Saved feeds
        </button>
        {savedOpen ? (
          lines.length === 0 ? <p className="hint">No saved feeds yet.</p> : lines.map((line) => (
            <div key={line.id} className="saved-feed">
              <p className="care-notes">{feedDisplayText(line.text)}</p>
              <FeedShots photos={line.photos} />
            </div>
          ))
        ) : null}
      </section>

      <section>
        <h2 className="section-label">Stall</h2>
        <p className="care-notes">{stallField(animal).trim() ? stallField(animal) : 'Not filled in yet.'}</p>
      </section>
      <section>
        <h2 className="section-label">Turnout</h2>
        <p className="care-notes">{turnoutField(animal).trim() ? turnoutField(animal) : 'Not filled in yet.'}</p>
      </section>

      <GearSection
        gear={gear}
        canEdit={canEdit}
        horseId={animal.id}
        deviceId={snap.settings.deviceId}
        onSave={onSaveGear}
      />

      {contacts.length > 0 ? (
        <section>
          <h2 className="section-label">Who to call</h2>
          {contacts.map((contact) => {
            const href = contact.phone ? vetTelHref(contact.phone) : ''
            return (
              <p key={contact.role} className="care-notes">
                {contact.role}: {contact.name}
                {href ? <> · <a href={href}>{contact.phone}</a></> : null}
              </p>
            )
          })}
        </section>
      ) : null}

      <section>
        <button type="button" className="care-fold" aria-expanded={historyOpen} onClick={() => setHistoryOpen((open) => !open)}>
          <span aria-hidden="true">{historyOpen ? '▾' : '▸'}</span>
          History
        </button>
        {historyOpen ? (
          <>
            {rides.length === 0 && done.length === 0 ? <p className="hint">No rides or check-offs yet.</p> : null}
            {rides.map((ride) => (
              <p key={ride.id} className="care-notes">{[ride.riddenOn, ride.riderName, ride.note].filter(Boolean).join(' · ')}</p>
            ))}
            {done.map((row) => (
              <p key={row.id} className="care-notes">{[row.date, row.titleSnapshot, row.personNameSnapshot].filter(Boolean).join(' · ')}</p>
            ))}
          </>
        ) : null}
      </section>

      <section>
        <h2 className="section-label">Other photos</h2>
        <AnimalGallery animal={animal} canWrite={canAddPhoto} canChangeProfile={false} part="extras" />
      </section>
    </div>
  )
}
