import { useState } from 'react'
import type { FeedDraft } from '../domain/feedLine'
import { feedingChoresForAnimal } from '../domain/animalFeeding'
import { editorFeedSelection, feedPlanWrites, mealEditsToSave, mealsForAnimal, sameAnimalProfile, type EditorFeedSelection, type FeedingPick } from '../domain/feedMenu'
import { FeedMenu } from '../ui/FeedMenu'
import type { MealItem, Snapshot } from '../domain/types'
import { shareFeedPhoto } from '../data/feedPhoto'
import { newId } from '../data/db'
import { localDate } from '../domain/dates'
import { buildToday, choresForAnimal } from '../domain/schedule'
import { canEditAnimalCare } from '../domain/memberAccess'
import {
  ANIMAL_CHOICES,
  HORSE_COLOR_HEX,
  animalCountLabel,
  animalColor,
  animalLabel,
  animalType,
  type AnimalType,
  type Horse,
  type HorseColor,
} from '../domain/types'
import { photoFailureSentence, shareAnimalPhoto, vetTelHref } from '../data/animalPhoto'
import { rememberAnimalPhotos } from '../data/animalGallery'
import { gallerySeedFromProfile } from '../domain/animalGallery'
import { profileDisplayName } from '../domain/ownerAccount'
import { useAuthSession } from '../state/useAuthSession'
import { useBarn } from '../state/BarnContext'
import { BarnNotes } from '../ui/BarnNotes'
import { CareCard } from '../ui/CareCard'
import { GearSection } from '../ui/GearSection'
import { RidesSection } from '../ui/RideLog'
import { AnimalGallery } from '../ui/AnimalGallery'
import { BackButton, PhotoField } from '../ui/chrome'
import { PastureFilterBar } from '../ui/PastureFilterBar'
import { filterChoices, filterGroups, groupAnimals, livePastures, type PastureFilter } from '../domain/pastures'
import { useAnimalPhoto } from '../ui/useAnimalPhoto'

const COLORS = Object.keys(HORSE_COLOR_HEX) as HorseColor[]

function AnimalFace({ animal }: { animal: Horse }) {
  const photo = useAnimalPhoto(animal)
  if (photo) return <img className="animal-photo" src={photo} alt="" />
  return <i style={{ background: HORSE_COLOR_HEX[animal.color] }} />
}

export function Horses({ onOpen }: { onOpen: (id: string) => void }) {
  const { snap, canWrite, features } = useBarn()
  const session = useAuthSession()
  const [pastureFilter, setPastureFilter] = useState<PastureFilter>('all')
  if (!snap) return null
  const canEditCare = canWrite && canEditAnimalCare(snap.settings.role, snap.settings.coOwner)
  const ownerLabel = profileDisplayName({
    peopleName: snap.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
    settingsName: snap.settings.ownerName,
    username: session.username,
  })
  const live = snap.horses.filter((horse) => !horse.deletedAt && !horse.archived)
  const active = live.filter((horse) => animalType(horse) === 'horse')
  const others = live.filter((horse) => animalType(horse) !== 'horse')
  const hidden = snap.horses.filter((horse) => !horse.deletedAt && horse.archived)
  const today = buildToday(snap, new Date())
  const openItems = [...today.overdue, ...today.feeding, ...today.care, ...today.other, ...today.extras]
  const pastureView = features.pastures && live.length > 0 && livePastures(snap.pastures).length > 0
  const pastureChoices = pastureView ? filterChoices(snap.pastures ?? [], live) : []
  const pastureKey = pastureChoices.some((choice) => choice.key === pastureFilter) ? pastureFilter : 'all'
  const pastureGroups = pastureView ? filterGroups(groupAnimals(live, snap.pastures ?? []), pastureKey) : []
  const openCount = (animal: Horse) =>
    openItems.filter((item) => item.openHorseIds.includes('*') || item.openHorseIds.includes(animal.id)).length

  return (
    <div className="screen">
      <header className="page-head">
        <div>
          <h1>Horses</h1>
          <p className="date-line">
            {active.length} {active.length === 1 ? 'horse' : 'horses'}
            {others.length > 0 ? ` · ${others.length} other ${others.length === 1 ? 'animal' : 'animals'}` : ''}
            {' · '}
            {animalCountLabel(live.length)}
          </p>
        </div>
        {canEditCare && active.length > 0 ? (
          <button type="button" className="btn-clay slim" onClick={() => onOpen('new')}>
            Add
          </button>
        ) : null}
      </header>
      {pastureView ? null : <p className="hint">Horses come first.</p>}
      <BarnNotes barnId={snap.settings.barnId ?? null} canWrite={canWrite} editorName={ownerLabel || snap.settings.ownerName} />
      {pastureView ? (
        <>
          <PastureFilterBar choices={pastureChoices} value={pastureKey} onChange={setPastureFilter} />
          {pastureGroups.map((group) => (
            <section key={group.key} className="pasture-group">
              <h2 className="pasture-head">
                {group.label}
                <small>{group.rows.length === 1 ? '1 animal' : `${group.rows.length} animals`}</small>
              </h2>
              <div className="stack">
                {group.rows.map((animal) => {
                  const count = openCount(animal)
                  return (
                    <button type="button" key={animal.id} className="horse-card clay" onClick={() => onOpen(animal.id)}>
                      <AnimalFace animal={animal} />
                      <span>
                        <strong>{animal.name}</strong>
                        <small>
                          {animalLabel(animal)}
                          {count > 0 ? ` · ${count} open today` : ' · clear today'}
                        </small>
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          ))}
          {canEditCare ? (
            <div className="stack">
              <button type="button" className="btn-clay" onClick={() => onOpen('new')}>Add a horse</button>
              <button type="button" className="btn-clay" onClick={() => onOpen('new-other')}>Add other animal</button>
            </div>
          ) : null}
        </>
      ) : null}
      {pastureView ? null : active.length === 0 ? (
        <div className="empty clay">
          <h2>No horses yet</h2>
          <p>Add the first one and the chores can name them.</p>
          {!canEditCare ? null : (
            <button type="button" className="btn-red" onClick={() => onOpen('new')}>
              Add a horse
            </button>
          )}
        </div>
      ) : (
        <div className="stack">
          {active.map((horse) => {
            const count = openItems.filter(
              (item) => item.openHorseIds.includes('*') || item.openHorseIds.includes(horse.id),
            ).length
            return (
              <button type="button" key={horse.id} className="horse-card clay" onClick={() => onOpen(horse.id)}>
                <AnimalFace animal={horse} />
                <span>
                  <strong>{horse.name}</strong>
                  <small>
                    {animalLabel(horse)}
                    {count > 0 ? ` · ${count} open today` : ' · clear today'}
                  </small>
                </span>
              </button>
            )
          })}
        </div>
      )}
      {pastureView ? null : (
      <section>
        <h2 className="section-label">Other animals</h2>
        <p className="hint">Cows, donkeys, pigs, chickens, goats, dogs, cats, rabbits, or another kind. Same chores as the horses.</p>
        {others.length === 0 ? <p className="hint">None yet.</p> : null}
        <div className="stack">
          {others.map((animal) => (
            <button type="button" key={animal.id} className="horse-card clay" onClick={() => onOpen(animal.id)}>
              <AnimalFace animal={animal} />
              <span>
                <strong>{animal.name}</strong>
                <small>{animalLabel(animal)}</small>
              </span>
            </button>
          ))}
        </div>
        {canEditCare ? (
          <button type="button" className="btn-clay" onClick={() => onOpen('new-other')}>
            Add other animal
          </button>
        ) : null}
      </section>
      )}
      {hidden.length > 0 ? (
        <section>
          <h2 className="section-label">Hidden</h2>
          <div className="stack">
            {hidden.map((horse) => (
              <button type="button" key={horse.id} className="horse-card clay" onClick={() => onOpen(horse.id)}>
                <i style={{ background: HORSE_COLOR_HEX[horse.color] }} />
                <span>
                  <strong>{horse.name}</strong>
                  <small>Hidden from the list</small>
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

function AnimalContacts({
  canWrite,
  contacts,
}: {
  canWrite: boolean
  contacts: {
    role: string
    emergency: boolean
    name: string
    phone: string
    setName: (value: string) => void
    setPhone: (value: string) => void
  }[]
}) {
  const visible = canWrite ? contacts : contacts.filter((contact) => contact.name.trim() || contact.phone.trim())
  if (visible.length === 0) return null
  return (
    <>
      <h2 className="block-label">Contacts</h2>
      {visible.map((contact) => {
        const href = vetTelHref(contact.phone)
        return (
          <div key={contact.role} className={contact.emergency ? 'contact-card emergency' : 'contact-card'}>
            <p className="contact-role">
              {contact.role}
              {contact.emergency ? <span> Emergency</span> : null}
            </p>
            {canWrite ? (
              <>
                <label className="field-wrap">
                  <span>{contact.role} name</span>
                  <input className="field" value={contact.name} onChange={(event) => contact.setName(event.target.value)} />
                </label>
                <label className="field-wrap">
                  <span>{contact.role} phone</span>
                  <input
                    className="field"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={contact.phone}
                    onChange={(event) => contact.setPhone(event.target.value)}
                  />
                </label>
                {href ? <a className="vet-phone" href={href}>{contact.phone.trim()}</a> : null}
              </>
            ) : (
              <>
                {contact.name.trim() ? <p>{contact.name.trim()}</p> : null}
                {href ? <a className="vet-phone" href={href}>{contact.phone.trim()}</a> : null}
              </>
            )}
          </div>
        )
      })}
    </>
  )
}

export function HorseDetail({
  id,
  onBack,
  onLogRide,
  onEditRide,
}: {
  id: string
  onBack: () => void
  onLogRide: () => void
  onEditRide: (rideId: string) => void
}) {
  const { snap, saveHorse, saveFeedLine, saveAnimalFeeding, saveAnimalGear, saveMealItem, canWrite, linkPending, features } = useBarn()
  const creatingOther = id === 'new-other'
  const creating = id === 'new' || creatingOther
  const existing = snap?.horses.find((horse) => horse.id === id && !horse.deletedAt)
  const canEditCare = Boolean(snap) && canWrite && canEditAnimalCare(snap?.settings.role, snap?.settings.coOwner)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [stall, setStall] = useState(existing?.stall ?? '')
  const [turnout, setTurnout] = useState(existing?.turnout ?? '')
  const [name, setName] = useState(existing?.name ?? '')
  const [kind, setKind] = useState<AnimalType>(existing ? animalType(existing) : creatingOther ? 'chicken' : 'horse')
  const [typeLabel, setTypeLabel] = useState(existing?.typeLabel ?? '')
  const [color, setColor] = useState<HorseColor>(existing?.color ?? (creatingOther ? 'palomino' : 'chestnut'))
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const feed = existing?.feed ?? ''
  const [feedByTime, setFeedByTime] = useState(Boolean(existing?.feedByTime))
  const supplements = existing?.supplements ?? ''
  const [sitterNotes, setSitterNotes] = useState(existing?.sitterNotes ?? '')
  const [vetName, setVetName] = useState(existing?.vetName ?? '')
  const [vetPhone, setVetPhone] = useState(existing?.vetPhone ?? '')
  const [farrierName, setFarrierName] = useState(existing?.farrierName ?? '')
  const [farrierPhone, setFarrierPhone] = useState(existing?.farrierPhone ?? '')
  const [dentistName, setDentistName] = useState(existing?.dentistName ?? '')
  const [dentistPhone, setDentistPhone] = useState(existing?.dentistPhone ?? '')
  const [pastureId, setPastureId] = useState<string | null>(existing?.pastureId ?? null)
  const [flockCount, setFlockCount] = useState(existing?.flockCount ? String(existing.flockCount) : '')
  const [photo, setPhoto] = useState<string | null>(existing?.photoDataUrl ?? null)
  const [error, setError] = useState('')
  const [confirmHide, setConfirmHide] = useState(false)
  const [confirmGone, setConfirmGone] = useState(false)
  const [feedReady, setFeedReady] = useState<string | null>(snap ? id : null)
  const [feedDrafts, setFeedDrafts] = useState<FeedDraft[]>(() => selectionFor(id, snap).drafts)
  const [allPicks, setAllPicks] = useState<FeedingPick[] | null>(() => selectionFor(id, snap).allPicks)
  const [taskPicks, setTaskPicks] = useState<Record<string, FeedingPick[] | null>>(() => selectionFor(id, snap).byTask)
  const [skippedTaskIds, setSkippedTaskIds] = useState<string[]>(() => selectionFor(id, snap).skippedTaskIds)
  const [mealDrafts, setMealDrafts] = useState<MealItem[]>(() => mealsForAnimal(snap?.mealItems ?? [], id))
  if (snap && feedReady !== id) {
    const next = selectionFor(id, snap)
    setFeedReady(id)
    setFeedDrafts(next.drafts)
    setAllPicks(next.allPicks)
    setTaskPicks(next.byTask)
    setSkippedTaskIds(next.skippedTaskIds)
    setMealDrafts(mealsForAnimal(snap.mealItems ?? [], id))
    setFeedByTime(Boolean(existing?.feedByTime))
  }

  if (!snap) return null
  const editing = creating || editingId === id
  if (!creating && existing && !editing) {
    return (
      <CareCard
        animal={existing}
        snap={snap}
        canEdit={canEditCare}
        canAddPhoto={canWrite}
        planLoading={linkPending}
        onBack={onBack}
        onEdit={() => setEditingId(id)}
        onSaveGear={(row) => void saveAnimalGear(row)}
      />
    )
  }

  if (!creating && !existing) {
    return (
      <div className="screen">
        <BackButton label="Horses" onClick={onBack} />
        <div className="empty clay">
          <h2>That horse isn't here</h2>
        </div>
      </div>
    )
  }

  async function save(archived = existing?.archived ?? false) {
    if (!canEditCare) return
    const clean = name.trim()
    if (!clean && kind !== 'chicken') {
      setError(kind === 'horse' ? 'A horse needs a name.' : kind === 'pig' ? 'Pigs need a name.' : 'This animal needs a name.')
      return
    }
    const animalName = clean || 'Chickens'
    if (kind === 'other' && !typeLabel.trim()) {
      setError('Name the kind of animal.')
      return
    }
    const now = new Date().toISOString()
    const id = existing?.id ?? newId()
    let photoDataUrl = existing?.photoDataUrl ?? null
    let photoPath = existing?.photoPath ?? null
    if (!existing) {
      photoDataUrl = photo
      photoPath = null
      if (photo) {
        try {
          const shared = await shareAnimalPhoto(id, photo)
          photoDataUrl = shared.dataUrl
          if (shared.photoPath) photoPath = shared.photoPath
          else if (shared.error) {
            const horse = horseFrom(id, animalName, now, archived, photoDataUrl, photoPath)
            await saveHorse(horse)
            await keepFirstPhoto(id, photoPath, photoDataUrl, now)
            setError(shared.error)
            return
          }
        } catch (error) {
          console.error('Could not save the animal photo', error)
          const horse = horseFrom(id, animalName, now, archived, photo, photoPath)
          await saveHorse(horse)
          await keepFirstPhoto(id, null, photo, now)
          setError(photoFailureSentence(error instanceof Error && /prepare|read the photo/i.test(error.message) ? 'could not prepare' : 'upload failed'))
          return
        }
      }
    }
    async function keepFirstPhoto(animalId: string, path: string | null, dataUrl: string | null, at: string) {
      const seed = gallerySeedFromProfile({
        animalId,
        barnId: snap?.settings.barnId ?? '',
        photoPath: path,
        photoDataUrl: dataUrl,
        now: at,
      })
      if (seed) await rememberAnimalPhotos([seed])
    }
    const horse = horseFrom(id, animalName, now, archived, photoDataUrl, photoPath)
    const taskIds = feedingChoresForAnimal(snap?.tasks ?? [], id).map((task) => task.id)
    const planned = feedPlanWrites({
      animal: existing ?? horse,
      lines: snap?.feedLines ?? [],
      feedings: snap?.animalFeedings ?? [],
      taskIds,
      deviceId: snap!.settings.deviceId,
      now,
      drafts: feedDrafts,
      feedByTime,
      allPicks,
      byTask: taskPicks,
      skippedTaskIds,
    })
    const mealWrites = mealEditsToSave(mealsForAnimal(snap?.mealItems ?? [], id), mealDrafts)
    try {
      if (!existing || !sameAnimalProfile(existing, horse)) await saveHorse(horse)
      for (const row of mealWrites) await saveMealItem(row)
      if (planned.lines.length === 0 && planned.feedings.length === 0) {
        if (!existing) await keepFirstPhoto(id, photoPath, photoDataUrl, now)
        window.dispatchEvent(new CustomEvent('dyf-toast', { detail: { message: 'Saved.', ms: 4000 } }))
        onBack()
        return
      }
      let photoError = ''
      for (const row of planned.lines) {
        if (row.deletedAt) {
          await saveFeedLine(row)
          continue
        }
        const photos = []
        for (const photo of row.photos) {
          if (photo.dataUrl && !photo.path) {
            const shared = await shareFeedPhoto(row.id, photo.slot, photo.dataUrl)
            photos.push({ ...photo, dataUrl: shared.dataUrl, path: shared.path })
            if (shared.error) photoError = shared.error
          } else {
            photos.push(photo)
          }
        }
        await saveFeedLine({ ...row, photos })
      }
      for (const row of planned.feedings) await saveAnimalFeeding(row)
      if (!existing) await keepFirstPhoto(id, photoPath, photoDataUrl, now)
      if (photoError) {
        setError(photoError)
        return
      }
      window.dispatchEvent(new CustomEvent('dyf-toast', { detail: { message: 'Saved.', ms: 4000 } }))
      onBack()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save that animal.')
    }
  }

  function horseFrom(
    id: string,
    animalName: string,
    now: string,
    archived: boolean,
    photoDataUrl: string | null,
    photoPath: string | null,
  ): Horse {
    return {
      id,
      name: animalName,
      type: kind,
      typeLabel: kind === 'other' ? typeLabel.trim() : '',
      flockCount: kind === 'chicken' && Number(flockCount) > 0 ? Math.round(Number(flockCount)) : null,
      color: kind === 'horse' ? color : color || animalColor(kind),
      notes,
      stall: stall.trim() ? stall : null,
      turnout: turnout.trim() ? turnout : null,
      feed: feed.trim(),
      feedByTime,
      supplements: supplements.trim(),
      sitterNotes: sitterNotes.trim(),
      vetName: vetName.trim(),
      vetPhone: vetPhone.trim(),
      farrierName: farrierName.trim(),
      farrierPhone: farrierPhone.trim(),
      dentistName: dentistName.trim(),
      dentistPhone: dentistPhone.trim(),
      ...(features.pastures ? { pastureId } : existing?.pastureId !== undefined ? { pastureId: existing.pastureId } : {}),
      photoDataUrl,
      photoPath,
      archived,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
      syncStatus: 'local',
      deviceId: snap!.settings.deviceId,
    }
  }

  const tasks = existing
    ? choresForAnimal(snap.tasks, existing.id).filter((task) => {
        if (task.kind === 'med' && task.medDays && task.startDate) {
          const end = new Date(task.startDate + 'T12:00:00')
          end.setDate(end.getDate() + task.medDays - 1)
          if (localDate() > localDate(end)) return false
        }
        return true
      })
    : []

  return (
    <div className="screen">
      {existing ? <BackButton label="Profile" onClick={() => setEditingId(null)} /> : <BackButton label="Horses" onClick={onBack} />}
      <h1>{existing ? existing.name : kind === 'horse' ? 'New horse' : kind === 'pig' ? 'New pigs' : kind === 'chicken' ? 'New chickens' : 'New animal'}</h1>
      <h2 className="block-label">Kind</h2>
      <div className="chips">
        {ANIMAL_CHOICES.map((choice) => (
              <button
                type="button"
                key={choice.type}
                className={kind === choice.type ? 'chip on' : 'chip'}
                onClick={() => {
                  setKind(choice.type)
                  setColor(animalColor(choice.type))
                }}
              >
                {choice.label}
              </button>
            ))}
          </div>
      {kind === 'other' ? (
        <label className="field-wrap">
          <span>Kind of animal</span>
          <input className="field" autoComplete="off" name="animal-kind" value={typeLabel} placeholder="Donkey" onChange={(event) => setTypeLabel(event.target.value)} />
        </label>
      ) : null}
      {kind === 'chicken' ? (
        <label className="field-wrap">
          <span>How many birds</span>
          <input className="field" inputMode="numeric" value={flockCount} placeholder="Optional" onChange={(event) => setFlockCount(event.target.value.replace(/[^\d]/g, ''))} />
        </label>
      ) : null}
      {existing ? (
        <AnimalGallery animal={existing} canWrite={canWrite} />
      ) : (
        <PhotoField photo={photo} onChange={setPhoto} />
      )}
      <label className="field-wrap">
            <span>{kind === 'chicken' ? 'Flock name' : 'Name'}</span>
            <input className="field" autoComplete="off" value={name} placeholder={kind === 'chicken' ? 'Optional' : ''} onChange={(event) => setName(event.target.value)} />
      </label>
      {features.pastures ? (
        <>
          <h2 className="block-label">Pasture</h2>
          {livePastures(snap.pastures).length === 0 ? (
            <p className="hint">No pastures yet. Add them in Setup, under Barn setup.</p>
          ) : (
            <div className="chips" role="group" aria-label="Pasture">
              <button type="button" className={pastureId === null || !livePastures(snap.pastures).some((row) => row.id === pastureId) ? 'chip on' : 'chip'} onClick={() => setPastureId(null)}>
                No pasture
              </button>
              {livePastures(snap.pastures).map((row) => (
                <button type="button" key={row.id} className={pastureId === row.id ? 'chip on' : 'chip'} onClick={() => setPastureId(row.id)}>
                  {row.name}
                </button>
              ))}
            </div>
          )}
        </>
      ) : null}
      {existing && kind === 'horse' ? <RidesSection horseId={existing.id} onLog={onLogRide} onEdit={onEditRide} /> : null}
      <FeedMenu
        canWrite={canEditCare}
        canDelete={canEditCare}
        feedByTime={feedByTime}
        onFeedByTime={setFeedByTime}
        drafts={feedDrafts}
        onDrafts={setFeedDrafts}
        animalId={id}
        tasks={snap.tasks}
        allPicks={allPicks}
        onAllPicks={setAllPicks}
        taskPicks={taskPicks}
        onTaskPicks={setTaskPicks}
        skippedTaskIds={skippedTaskIds}
        onSkippedTaskIds={setSkippedTaskIds}
        meals={mealDrafts}
        onMeals={setMealDrafts}
      />
      {existing ? (
        <GearSection
          gear={snap.animalGear ?? []}
          canEdit={canEditCare}
          horseId={existing.id}
          deviceId={snap.settings.deviceId}
          onSave={(row) => void saveAnimalGear(row)}
        />
      ) : null}
      <label className="field-wrap">
        <span>Sitter notes</span>
        <textarea
          className="field"
          rows={3}
          autoComplete="off"
          value={sitterNotes}
          onChange={(event) => setSitterNotes(event.target.value)}
          placeholder="Plain instructions a sitter can follow"
        />
      </label>
      <AnimalContacts
        canWrite={canEditCare}
        contacts={[
          { role: 'Vet', emergency: true, name: vetName, phone: vetPhone, setName: setVetName, setPhone: setVetPhone },
          { role: 'Farrier', emergency: false, name: farrierName, phone: farrierPhone, setName: setFarrierName, setPhone: setFarrierPhone },
          { role: 'Dentist', emergency: false, name: dentistName, phone: dentistPhone, setName: setDentistName, setPhone: setDentistPhone },
        ]}
      />
      <h2 className="block-label">Color</h2>
      <div className="swatches">
        {COLORS.map((swatch) => (
          <button
            type="button"
            key={swatch}
            className={color === swatch ? 'swatch on' : 'swatch'}
            style={{ background: HORSE_COLOR_HEX[swatch] }}
            aria-label={swatch}
            onClick={() => setColor(swatch)}
          />
        ))}
      </div>
      <label className="field-wrap">
        <span>Stall</span>
        <textarea className="field care-notes" rows={3} value={stall} onChange={(event) => setStall(event.target.value)} placeholder="One detail per line" />
      </label>
      <label className="field-wrap">
        <span>Turnout</span>
        <textarea className="field care-notes" rows={3} value={turnout} onChange={(event) => setTurnout(event.target.value)} placeholder="One detail per line" />
      </label>
      <label className="field-wrap">
        <span>Other notes</span>
        <textarea className="field" rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} />
      </label>
      {existing && tasks.length > 0 ? (
        <>
          <h2 className="block-label">On their list</h2>
          <ul className="plain">
            {tasks.map((task) => (
              <li key={task.id}>{task.title}</li>
            ))}
          </ul>
        </>
      ) : null}
      {error ? <p className="hint warn">{error}</p> : null}
      {!canEditCare && existing ? <p className="hint">Only the barn owner can change this profile. You can still add photos.</p> : null}
      <button type="button" className="btn-red" disabled={!canEditCare} onClick={() => void save(existing?.archived ?? false)}>
        Save
      </button>
      {existing && canEditCare ? (
        confirmHide ? (
          <>
            <BackButton label="Back" onClick={() => setConfirmHide(false)} />
            <p className="hint warn">Hide {existing.name} from the barn?</p>
            <button type="button" className="btn-quiet" onClick={() => void save(true)}>
              Hide from the barn
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn-quiet"
            disabled={!canWrite}
            onClick={() => {
              if (existing.archived) {
                void save(false)
                return
              }
              setConfirmHide(true)
            }}
          >
            {existing.archived ? 'Bring back to the barn' : 'Hide from the barn'}
          </button>
        )
      ) : null}
      {existing && canEditCare ? (
        confirmGone ? (
          <>
            <BackButton label="Back" onClick={() => setConfirmGone(false)} />
            <p className="hint warn">Delete {existing.name}? They leave the lists. Past check-offs stay.</p>
            <button
              type="button"
              className="btn-red"
              onClick={() => {
                const now = new Date().toISOString()
                void saveHorse({ ...existing, deletedAt: now, updatedAt: now }).then(() => onBack())
              }}
            >
              Delete animal
            </button>
          </>
        ) : (
          <button type="button" className="btn-quiet" onClick={() => setConfirmGone(true)}>
            Delete animal
          </button>
        )
      ) : null}
    </div>
  )
}

function selectionFor(horseId: string, snap: Snapshot | null): EditorFeedSelection {
  const animal = snap?.horses.find((horse) => horse.id === horseId)
  if (!snap || !animal) return { drafts: [], allPicks: null, byTask: {}, skippedTaskIds: [] }
  return editorFeedSelection({
    animal,
    lines: snap.feedLines ?? [],
    feedings: snap.animalFeedings ?? [],
    taskIds: feedingChoresForAnimal(snap.tasks, horseId).map((task) => task.id),
  })
}
