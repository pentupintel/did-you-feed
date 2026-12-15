import { useEffect, useState } from 'react'
import { cleanMealFields, feedNameOnly, splitFeedInstruction } from '../domain/feedInstruction'
import { localDate } from '../domain/dates'
import { canEditAnimalCare } from '../domain/memberAccess'
import { asksWaterChecked } from '../domain/waterChecked'
import { saveAskWaterChecked, saveRoundBaleButton, saveRoundBaleFields } from '../data/remote'
import { readRoundBaleFields, showsRoundBaleButton } from '../domain/roundBale'
import { RoundBaleFields } from '../ui/RoundBaleFields'
import { planFeedingSchedule } from '../data/feedingTimes'
import { FeedingScheduleSection } from '../ui/FeedingSchedule'
import { dailyFeedingError } from '../domain/careCard'
import { setupGaps } from '../domain/calendarMarks'
import { portionForLine, portionLabel } from '../domain/mealPlan'
import { feedDisplayText } from '../domain/feedMenu'
import { useBarn } from '../state/BarnContext'
import { useAuthSession } from '../state/useAuthSession'
import { AccessPanel } from './Access'
import { plainTextField } from '../ui/plainField'
import { BackButton, HorsePicker, SwitchRow } from '../ui/chrome'
import { newId } from '../data/db'
import { PastureSettings } from '../ui/PastureSettings'
import { clockKey } from '../data/taskDedupe'
import {
  planMealItemSave,
  removeSomeAnimalsFeedingPrompt,
  someAnimalsFeedingSummary,
  someAnimalsFeedings,
  type MealDraftRow,
} from '../domain/someAnimalsFeedings'
import type { MealItem, Task } from '../domain/types'

export function BarnSetup({ onBack }: { onBack: () => void }) {
  const { snap, features, reload, updateProfile, saveTask, removeTask, addChip, renameChip, removeChip, moveChip, canWrite, saveMealItem } = useBarn()
  const session = useAuthSession()
  const [section, setSection] = useState<'home' | 'feeding' | 'people' | 'settings' | 'meal' | 'mealEdit' | 'pastures'>('home')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [barn, setBarn] = useState(snap?.settings.barnName ?? '')
  const [chip, setChip] = useState('')
  const [confirmChip, setConfirmChip] = useState<string | null>(null)
  const [mealName, setMealName] = useState('')
  const [mealTime, setMealTime] = useState('')
  const [eaters, setEaters] = useState<string[]>([])
  const [mealError, setMealError] = useState('')

  useEffect(() => {
    setBarn(snap?.settings.barnName ?? '')
  }, [snap?.settings.barnName])

  if (!snap) return null
  const canEdit = canWrite && canEditAnimalCare(snap.settings.role, snap.settings.coOwner)
  if (!canEdit) {
    return (
      <div className="screen barn-setup">
        <BackButton label="Today" onClick={onBack} />
        <h1>Barn setup</h1>
        <p className="hint">The owner sets feeding times, access, and barn settings.</p>
      </div>
    )
  }
  const chips = snap.chips.filter((item) => !item.deletedAt).sort((a, b) => a.sort - b.sort)
  const animals = snap.horses.filter((horse) => !horse.deletedAt && !horse.archived)
  const someAnimals = someAnimalsFeedings(snap.tasks)
  const editing = editingId ? someAnimals.find((task) => task.id === editingId) ?? null : null
  const mealItems = snap.mealItems ?? []

  function openAdd() {
    setEditingId(null)
    setMealName('')
    setMealTime('')
    setEaters([])
    setMealError('')
    setSection('meal')
  }

  function openEdit(task: Task) {
    setEditingId(task.id)
    setMealName(task.title)
    setMealTime(clockKey(task.time))
    setEaters(task.horseIds.filter((id) => animals.some((animal) => animal.id === id)))
    setMealError('')
    setSection('mealEdit')
  }

  function leaveForm() {
    setEditingId(null)
    setMealName('')
    setMealTime('')
    setEaters([])
    setMealError('')
    setSection('feeding')
  }

  async function saveMeals(taskId: string, rows: MealDraftRow[], now: string) {
    const writes = planMealItemSave({
      taskId,
      existing: mealItems,
      picked: rows,
      now,
      deviceId: snap!.settings.deviceId,
      id: () => crypto.randomUUID(),
    })
    for (const row of writes) await saveMealItem(row)
  }

  return (
    <div className="screen barn-setup">
      {section === 'home' ? <BackButton label="Today" onClick={onBack} /> : section === 'meal' || section === 'mealEdit' ? null : <BackButton label="Barn setup" onClick={() => setSection('home')} />}
      <header className="page-head">
        <h1>{section === 'people' ? 'People & Access' : 'Barn setup'}</h1>
      </header>
      {section === 'home' ? (
        <div className="stack">
          <button type="button" className="horse-card clay" onClick={() => setSection('feeding')}>
            <span><strong>Feeding schedule</strong><small>Times, and who eats</small></span>
          </button>
          <button type="button" className="horse-card clay" onClick={() => setSection('people')}>
            <span><strong>People & Access</strong><small>Helpers, sitters, and co-owners</small></span>
          </button>
          <button type="button" className="horse-card clay" onClick={() => setSection('settings')}>
            <span><strong>Barn settings</strong><small>Name, water check, quick notes</small></span>
          </button>
          {features.pastures ? (
            <button type="button" className="horse-card clay" onClick={() => setSection('pastures')}>
              <span><strong>Pastures</strong><small>Fields and paddocks your animals use</small></span>
            </button>
          ) : null}
          {setupGaps({
            animals: snap.horses,
            mealItems: snap.mealItems ?? [],
            feedings: snap.animalFeedings ?? [],
          }).length > 0 ? (
            <section className="clay pad">
              <h2 className="section-label">Still to set</h2>
              {setupGaps({
                animals: snap.horses,
                mealItems: snap.mealItems ?? [],
                feedings: snap.animalFeedings ?? [],
              }).map((gap) => (
                <p key={gap} className="hint">{gap}</p>
              ))}
            </section>
          ) : null}
        </div>
      ) : null}

      {section === 'pastures' && features.pastures ? <PastureSettings /> : null}

      {section === 'feeding' ? (
        <>
          <h2 className="section-label">Feeding schedule</h2>
          <p className="hint">Changing a time moves today’s open feeding and the ones still ahead. Finished days stay as they were.</p>
          <FeedingScheduleSection
            tasks={snap.tasks}
            canWrite={canWrite}
            canDelete={canEdit}
            onSave={async (next) => {
              const plan = planFeedingSchedule({
                schedule: next,
                existing: snap.tasks,
                today: localDate(),
                now: new Date().toISOString(),
                deviceId: snap.settings.deviceId,
                id: () => crypto.randomUUID(),
              })
              for (const task of plan.save) await saveTask(task)
              for (const id of plan.deleteIds) await removeTask(id)
            }}
          />
          <p className="hint">These times are for the whole barn. To feed only some animals, use Add a feeding for some animals.</p>
          {someAnimals.length > 0 ? (
            <>
              <h2 className="section-label">Feedings for some animals</h2>
              <div className="stack">
                {someAnimals.map((task) => (
                  <button
                    type="button"
                    key={task.id}
                    className="horse-card clay some-animals-row"
                    onClick={() => openEdit(task)}
                  >
                    <span>
                      <strong>{someAnimalsFeedingSummary(task, snap.horses)}</strong>
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : null}
          <button type="button" className="btn-clay" onClick={openAdd}>Add a feeding for some animals</button>
        </>
      ) : null}

      {section === 'meal' ? (
        <DailyFeeding
          key="new"
          heading="Add a feeding for some animals"
          animals={animals}
          lines={snap.feedLines ?? []}
          name={mealName}
          time={mealTime}
          eaters={eaters}
          error={mealError}
          onName={setMealName}
          onTime={setMealTime}
          onEaters={setEaters}
          onBack={leaveForm}
          onSave={async (rows) => {
            const error = dailyFeedingError({ name: mealName, time: mealTime, animalIds: eaters })
            if (error) {
              setMealError(error)
              return
            }
            const now = new Date().toISOString()
            const task = {
              id: newId(),
              title: mealName.trim(),
              kind: 'feeding' as const,
              horseIds: eaters,
              time: mealTime,
              startDate: localDate(),
              repeat: { type: 'daily' as const },
              pinToTodayOn: null,
              showOnCalendar: true,
              alerts: true,
              medDays: null,
              dose: null,
              notes: '',
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
              syncStatus: 'local' as const,
              deviceId: snap.settings.deviceId,
            }
            await saveTask(task)
            await saveMeals(task.id, rows, now)
            leaveForm()
          }}
        />
      ) : null}

      {section === 'mealEdit' && editing ? (
        <DailyFeeding
          key={editing.id}
          heading="Edit feeding for some animals"
          animals={animals}
          lines={snap.feedLines ?? []}
          initialMeals={mealItems.filter((row) => row.taskId === editing.id && !row.deletedAt)}
          name={mealName}
          time={mealTime}
          eaters={eaters}
          error={mealError}
          onName={setMealName}
          onTime={setMealTime}
          onEaters={setEaters}
          onBack={leaveForm}
          onSave={async (rows) => {
            const error = dailyFeedingError({ name: mealName, time: mealTime, animalIds: eaters })
            if (error) {
              setMealError(error)
              return
            }
            const now = new Date().toISOString()
            await saveTask({ ...editing, title: mealName.trim(), time: mealTime, horseIds: eaters, updatedAt: now })
            await saveMeals(editing.id, rows, now)
            leaveForm()
          }}
          onRemove={async () => {
            const now = new Date().toISOString()
            await removeTask(editing.id)
            for (const row of mealItems.filter((item) => item.taskId === editing.id && !item.deletedAt)) {
              await saveMealItem({ ...row, deletedAt: now, updatedAt: now })
            }
            leaveForm()
          }}
        />
      ) : null}
      {section === 'mealEdit' && !editing ? (
        <>
          <BackButton label="Back" onClick={leaveForm} />
          <p className="hint">This feeding was removed.</p>
        </>
      ) : null}

      {section === 'people' ? (
        <AccessPanel settings={snap.settings} ownerName={snap.settings.ownerName} username={session.username} onChange={() => undefined} />
      ) : null}

      {section === 'settings' ? (
        <>
          <h2 className="section-label">Barn settings</h2>
          <label className="field-wrap">
            <span>Barn name</span>
            <input className="field" {...plainTextField} value={barn} onChange={(event) => setBarn(event.target.value)} onBlur={() => { if (barn.trim() && barn.trim() !== snap.settings.barnName) void updateProfile({ barnName: barn }) }} />
          </label>
          <SwitchRow
            label="Ask 'Water checked' at feedings"
            hint="Turn this off if the waterers fill themselves."
            on={asksWaterChecked(snap.settings.askWaterChecked)}
            onChange={(on) => { void saveAskWaterChecked(on).then(() => reload()) }}
          />
          <SwitchRow
            label="Need round bale button"
            hint="Adds a Need round bale button to Today. It alerts everyone like Low on feed. Turn it off when you do not need it."
            on={showsRoundBaleButton(snap.settings.roundBaleButton)}
            onChange={(on) => { void saveRoundBaleButton(on).then(() => reload()) }}
          />
          {showsRoundBaleButton(snap.settings.roundBaleButton) ? (
            <RoundBaleFields
              fields={readRoundBaleFields(snap.settings.roundBaleFields)}
              onChange={(next) => { void saveRoundBaleFields(next).then(() => reload()) }}
            />
          ) : null}
          <h2 className="section-label">Quick notes</h2>
          {chips.map((item, index) => (
            <div key={item.id} className="chip-row clay">
              <ChipName label={item.label} onSave={(value) => void renameChip(item, value)} />
              <button type="button" className="icon-btn" aria-label="Move up" disabled={index === 0} onClick={() => void moveChip(item.id, -1)}>↑</button>
              <button type="button" className="icon-btn" aria-label="Move down" disabled={index === chips.length - 1} onClick={() => void moveChip(item.id, 1)}>↓</button>
              {confirmChip === item.id ? (
                <>
                  <button type="button" className="btn-quiet" onClick={() => setConfirmChip(null)}>Back</button>
                  <button type="button" className="btn-quiet" onClick={() => { void removeChip(item.id); setConfirmChip(null) }}>Remove</button>
                </>
              ) : (
                <button type="button" className="icon-btn" aria-label={`Remove ${item.label}`} onClick={() => setConfirmChip(item.id)}>×</button>
              )}
            </div>
          ))}
          <div className="split">
            <input className="field" {...plainTextField} value={chip} placeholder="Add a quick note" aria-label="Add a quick note" onChange={(event) => setChip(event.target.value)} />
            <button type="button" className="btn-clay" onClick={() => { if (!chip.trim()) return; void addChip(chip); setChip('') }}>Add</button>
          </div>
        </>
      ) : null}
    </div>
  )
}

function DailyFeeding({
  heading,
  animals,
  lines,
  initialMeals = [],
  name,
  time,
  eaters,
  error,
  onName,
  onTime,
  onEaters,
  onBack,
  onSave,
  onRemove,
}: {
  heading: string
  initialMeals?: MealItem[]
  onRemove?: () => Promise<void>
  animals: { id: string; name: string; color: import('../domain/types').HorseColor; deletedAt: string | null; archived: boolean }[]
  lines: import('../domain/types').FeedLine[]
  name: string
  time: string
  eaters: string[]
  error: string
  onName: (value: string) => void
  onTime: (value: string) => void
  onEaters: (ids: string[]) => void
  onBack: () => void
  onSave: (rows: MealDraftRow[]) => Promise<void>
}) {
  const [amounts, setAmounts] = useState<Record<string, { amount: string; unit: string; prep: string; on: boolean }>>(() => {
    const start: Record<string, { amount: string; unit: string; prep: string; on: boolean }> = {}
    for (const meal of initialMeals) {
      // Build 123: an older row that kept "Senior · 1 scoop" in its name opens with the amount filled in.
      const clean = cleanMealFields(meal)
      if (meal.lineId) start[meal.lineId] = { amount: clean.amount, unit: clean.unit, prep: clean.prep, on: true }
    }
    return start
  })
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [formError, setFormError] = useState('')
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const unclear = eaters.flatMap((horseId) =>
          lines.filter((line) => line.horseId === horseId && !line.deletedAt && amounts[line.id]?.on && !amounts[line.id]!.amount.trim() && splitFeedInstruction(line.text).status === 'ambiguous'),
        )
        if (unclear.length > 0) {
          setFormError('Add the amount for ' + feedDisplayText(unclear[0]!.text).split(':')[0]!.trim() + ' at this feeding.')
          return
        }
        setFormError('')
        const rows = eaters.flatMap((horseId) => {
          const mine = lines.filter((line) => line.horseId === horseId && !line.deletedAt && line.text.trim())
          return mine.flatMap((line) => {
            const picked = amounts[line.id]
            if (!picked?.on) return []
            const portion = portionForLine({
              lineId: line.id,
              name: picked.amount.trim() || picked.unit.trim() ? feedNameOnly(line.text) : feedDisplayText(line.text),
              amount: picked.amount,
              unit: picked.unit,
              prep: picked.prep,
            })
            return [{
              horseId,
              lineId: line.id,
              name: portion.name,
              amount: portion.amount,
              unit: portion.unit,
              prep: portion.prep,
            }]
          })
        })
        void onSave(rows)
      }}
    >
      <BackButton label="Back" onClick={onBack} />
      <h2 className="section-label">{heading}</h2>
      <label className="field-wrap">
        <span>Name</span>
        <input className="field" value={name} placeholder="Lunch" onChange={(event) => onName(event.target.value)} />
      </label>
      <label className="field-wrap">
        <span>Time</span>
        <input className="field" type="time" value={time} onChange={(event) => onTime(event.target.value)} />
      </label>
      <h3 className="block-label">Who eats at this time?</h3>
      <HorsePicker horses={animals as never} selected={eaters} onChange={onEaters} />
      {eaters.map((horseId) => {
        const animal = animals.find((row) => row.id === horseId)
        const mine = lines.filter((line) => line.horseId === horseId && !line.deletedAt && line.text.trim())
        return (
          <section key={horseId}>
            <h3 className="block-label">{animal?.name}</h3>
            {mine.length === 0 ? <p className="hint">No saved feeds for this animal.</p> : null}
            {mine.map((line) => {
              const picked = amounts[line.id] ?? { amount: '', unit: '', prep: '', on: false }
              return (
                <div key={line.id} className="care-meal">
                  <label className="water-checked">
                    <input
                      type="checkbox"
                      checked={picked.on}
                      onChange={() => {
                        const split = splitFeedInstruction(line.text)
                        const fill = !picked.on && split.status === 'clear'
                        setAmounts((current) => ({
                          ...current,
                          [line.id]: { ...picked, on: !picked.on, amount: fill ? split.amount : '', unit: fill ? split.unit : '', prep: fill ? split.prep : '' },
                        }))
                      }}
                    />
                    {feedDisplayText(line.text)}
                  </label>
                  {picked.on ? (
                    <div className="pair">
                      <input className="field" placeholder="Amount" aria-label={`Amount for ${feedDisplayText(line.text)}`} value={picked.amount} onChange={(event) => setAmounts((current) => ({ ...current, [line.id]: { ...picked, amount: event.target.value } }))} />
                      <input className="field" placeholder="Unit" aria-label={`Unit for ${feedDisplayText(line.text)}`} value={picked.unit} onChange={(event) => setAmounts((current) => ({ ...current, [line.id]: { ...picked, unit: event.target.value } }))} />
                      <input className="field" placeholder="Prep" aria-label={`Prep for ${feedDisplayText(line.text)}`} value={picked.prep} onChange={(event) => setAmounts((current) => ({ ...current, [line.id]: { ...picked, prep: event.target.value } }))} />
                    </div>
                  ) : null}
                  {picked.on && !picked.amount.trim() && splitFeedInstruction(line.text).status === 'ambiguous' ? (
                    <p className="hint warn">This feed lists more than one amount. Type the amount for this feeding.</p>
                  ) : null}
                  {picked.on ? <p className="hint">{portionLabel(portionForLine({ lineId: line.id, name: picked.amount.trim() || picked.unit.trim() ? feedNameOnly(line.text) : feedDisplayText(line.text), amount: picked.amount, unit: picked.unit, prep: picked.prep }))}</p> : null}
                </div>
              )
            })}
          </section>
        )
      })}
      {formError || error ? <p className="hint warn">{formError || error}</p> : null}
      {onRemove && confirmRemove ? (
        <div className="stack some-animals-remove">
          <BackButton label="Back" onClick={() => setConfirmRemove(false)} />
          <p className="hint warn">{removeSomeAnimalsFeedingPrompt(name)}</p>
          <button
            type="button"
            className="btn-red"
            disabled={removing}
            onClick={() => {
              setRemoving(true)
              void onRemove().finally(() => setRemoving(false))
            }}
          >
            Remove
          </button>
          <button type="button" className="btn-quiet" onClick={() => setConfirmRemove(false)}>Cancel</button>
        </div>
      ) : (
        <>
          <button type="submit" className="btn-red">Save feeding</button>
          {onRemove ? (
            <button type="button" className="btn-quiet some-animals-remove-btn" onClick={() => setConfirmRemove(true)}>
              Remove this feeding
            </button>
          ) : null}
        </>
      )}
    </form>
  )
}

function ChipName({ label, onSave }: { label: string; onSave: (value: string) => void }) {
  const [value, setValue] = useState(label)
  useEffect(() => setValue(label), [label])
  return (
    <input
      className="field"
      {...plainTextField}
      value={value}
      aria-label={`Quick note ${label}`}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        if (value.trim() && value.trim() !== label) onSave(value)
        else setValue(label)
      }}
    />
  )
}
