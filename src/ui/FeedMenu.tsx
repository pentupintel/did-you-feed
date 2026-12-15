import { useState } from 'react'
import { formatTime } from '../domain/dates'
import { feedingChoresForAnimal } from '../domain/animalFeeding'
import {
  FEED_ITEM_KINDS,
  activeFeedingIds,
  canRemoveAnimalFeeding,
  defaultFeedingPicks,
  draftsFromMenu,
  editorAsideLabels,
  editorSlotLabels,
  feedingCadenceLabel,
  feedDisplayText,
  formatFeedLineText,
  mealSlotLabel,
  skippedFeedingIds,
  type FeedItemKind,
  type FeedMenuItem,
  type FeedingPick,
  withFeedTag,
} from '../domain/feedMenu'
import { FEED_PHOTO_CAP, canAddFeedLine, emptyFeedDraft, type FeedDraft } from '../domain/feedLine'
import type { MealItem, Task } from '../domain/types'
import { FeedPhoto } from './FeedPhoto'
import { Sheet } from './chrome'

export function FeedMenu({
  canWrite,
  canDelete = false,
  feedByTime,
  onFeedByTime,
  drafts,
  onDrafts,
  animalId,
  tasks,
  allPicks,
  onAllPicks,
  taskPicks,
  onTaskPicks,
  skippedTaskIds,
  onSkippedTaskIds,
  meals = [],
  onMeals,
}: {
  canWrite: boolean
  canDelete?: boolean
  feedByTime: boolean
  onFeedByTime: (on: boolean) => void
  drafts: FeedDraft[]
  onDrafts: (next: FeedDraft[]) => void
  animalId: string
  tasks: Task[]
  allPicks: FeedingPick[] | null
  onAllPicks: (picks: FeedingPick[] | null) => void
  taskPicks: Record<string, FeedingPick[] | null>
  onTaskPicks: (next: Record<string, FeedingPick[] | null>) => void
  skippedTaskIds: string[]
  onSkippedTaskIds: (ids: string[]) => void
  meals?: MealItem[]
  onMeals?: (next: MealItem[]) => void
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [removingItem, setRemovingItem] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const items = drafts.filter((draft) => (draft.name ?? draft.text).trim())
  const named = items.map((draft) => ({ name: draft.name ?? draft.text, amount: draft.amount ?? '' }))
  const liveMeals = meals.filter((meal) => !meal.deletedAt && mealSlotLabel(meal))
  const chores = feedingChoresForAnimal(tasks, animalId)
  const activeIds = new Set(activeFeedingIds(chores.map((task) => task.id), skippedTaskIds))
  const activeChores = chores.filter((task) => activeIds.has(task.id))
  const removedChores = chores.filter((task) => skippedFeedingIds(chores.map((row) => row.id), skippedTaskIds).includes(task.id))
  const cadence = feedingCadenceLabel(activeChores.map((task) => task.title))
  const removingTask = chores.find((task) => task.id === removing) ?? null

  const slotItems = items.map((draft) => ({
    id: draft.id,
    name: draft.name ?? draft.text,
    amount: draft.amount ?? '',
    taskIds: draft.taskIds ?? null,
  }))
  const aside = editorAsideLabels({ items: slotItems, feedByTime, allPicks, taskPicks })

  function summary(taskId: string | null, picks: FeedingPick[] | null): string {
    const chosen = editorSlotLabels({ items: slotItems, taskId, picks, feedByTime })
    const mealLabels = taskId ? liveMeals.filter((meal) => meal.taskId === taskId).map((meal) => mealSlotLabel(meal)) : []
    return [...chosen, ...mealLabels].join(', ')
  }

  function changeMeal(id: string, patch: Partial<Pick<MealItem, 'name' | 'amount' | 'unit'>>) {
    if (!onMeals) return
    onMeals(meals.map((meal) => (meal.id === id ? { ...meal, ...patch } : meal)))
  }

  return (
    <>
      <h2 className="block-label">Feedings</h2>
      {named.length === 0 && liveMeals.length === 0 ? (
        <p className="hint">Add what they eat first. Then you can build a feeding from that list.</p>
      ) : (
        <>
          {canWrite ? (
            <button type="button" className={feedByTime ? 'switch on' : 'switch'} aria-pressed={feedByTime} onClick={() => onFeedByTime(!feedByTime)}>
              <span>
                <strong>Different feed at different times</strong>
                <small>{feedByTime ? 'Each feeding has its own items' : 'One feeding, day and night'}</small>
              </span>
              <i />
            </button>
          ) : (
            <p className="hint">{feedByTime ? 'Different feed at different times' : 'One feeding, day and night'}</p>
          )}
          {feedByTime ? (
            chores.length === 0 ? (
              <p className="hint">Add a feeding time on Profile, then choose what goes in it.</p>
            ) : (
              <>
                {cadence ? <p className="hint">{cadence}</p> : null}
                {activeChores.map((task) => (
                  <div key={task.id} className="clay pad">
                    <strong>{task.title}</strong>
                    <p className="hint">{task.time ? formatTime(task.time) : 'Anytime'} · {summary(task.id, taskPicks[task.id] ?? null) || 'Nothing chosen yet'}</p>
                    <MealFields meals={liveMeals.filter((meal) => meal.taskId === task.id)} canWrite={canWrite} onChange={changeMeal} />
                    {canWrite ? (
                      <div className="feed-card-actions">
                        <button type="button" className="btn-clay" onClick={() => setEditing(task.id)}>
                          Choose items
                        </button>
                        {canRemoveAnimalFeeding(activeChores.length) ? (
                          <button type="button" className="btn-quiet" onClick={() => setRemoving(task.id)}>
                            Remove this feeding
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
                {canWrite && removedChores.length > 0 ? (
                  <button type="button" className="btn-clay" onClick={() => setAdding(true)}>
                    Add a feeding
                  </button>
                ) : null}
              </>
            )
          ) : (
            <div className="clay pad">
              <strong>Every feeding</strong>
              <p className="hint">{summary(null, allPicks) || 'Nothing chosen yet'}</p>
              {canWrite ? (
                <button type="button" className="btn-clay" onClick={() => setEditing('all')}>
                  Choose items
                </button>
              ) : null}
            </div>
          )}
          {(feedByTime ? chores.filter((task) => !activeIds.has(task.id)) : chores)
            .filter((task) => liveMeals.some((meal) => meal.taskId === task.id))
            .map((task) => (
              <div key={task.id} className="clay pad">
                <strong>{task.title}</strong>
                <p className="hint">{summary(task.id, null)}</p>
                <MealFields meals={liveMeals.filter((meal) => meal.taskId === task.id)} canWrite={canWrite} onChange={changeMeal} />
              </div>
            ))}
          {aside.map((group) => (
            <div key={group.title} className="clay pad">
              <strong>{group.title}</strong>
              <p className="hint">{group.labels.join(', ')}</p>
            </div>
          ))}
        </>
      )}

      <h2 className="block-label">What they eat</h2>
      <p className="hint">Every feed, hay, supplement, and medication. Feedings are built from this list.</p>
      {drafts.map((draft, index) => (
        <div className="feed-menu-item" key={draft.id}>
          <span className="pill-row">
            <input
              className="field"
              value={draft.name ?? ''}
              placeholder="Purina Equine Senior"
              aria-label={`Feed item ${index + 1}`}
              disabled={!canWrite}
              onChange={(event) => onDrafts(drafts.map((row) => (row.id === draft.id ? sync(row, { name: event.target.value }) : row)))}
            />
            {canDelete ? (
              <button type="button" className="icon-btn" aria-label={`Remove item ${index + 1}`} onClick={() => setRemovingItem(draft.id)}>
                ×
              </button>
            ) : null}
          </span>
          <input
            className="field"
            value={draft.amount ?? ''}
            placeholder="2 qt"
            aria-label={`Amount for item ${index + 1}`}
            disabled={!canWrite}
            onChange={(event) => onDrafts(drafts.map((row) => (row.id === draft.id ? sync(row, { amount: event.target.value }) : row)))}
          />
          <div className="chips">
            {FEED_ITEM_KINDS.map((kind) => (
              <button
                type="button"
                key={kind.id}
                className={draft.kind === kind.id ? 'chip on' : 'chip'}
                disabled={!canWrite}
                onClick={() =>
                  onDrafts(drafts.map((row) => (row.id === draft.id ? sync(row, { kind: row.kind === kind.id ? '' : kind.id }) : row)))
                }
              >
                {kind.label}
              </button>
            ))}
          </div>
          <div className="feed-shots">
            {Array.from({ length: FEED_PHOTO_CAP }, (_, slot) => (
              <FeedPhoto
                key={slot}
                photo={draft.photos[slot]}
                onPick={
                  canWrite
                    ? (dataUrl) => {
                        const photos = draft.photos.slice() as FeedDraft['photos']
                        photos[slot] = dataUrl ? { dataUrl, path: draft.photos[slot]?.path ?? null } : null
                        onDrafts(drafts.map((row) => (row.id === draft.id ? { ...row, photos } : row)))
                      }
                    : undefined
                }
              />
            ))}
          </div>
        </div>
      ))}
      {canWrite && canAddFeedLine(drafts.length) ? (
        <button type="button" className="btn-clay" onClick={() => onDrafts([...drafts, sync(emptyFeedDraft(), { name: '' })])}>
          Add another item
        </button>
      ) : null}

      {removingItem ? (
        <Sheet title="Remove this item" onClose={() => setRemovingItem(null)}>
          <p className="hint">Remove this from what they eat?</p>
          <button
            type="button"
            className="btn-red"
            onClick={() => {
              onDrafts(drafts.filter((row) => row.id !== removingItem))
              setRemovingItem(null)
            }}
          >
            Remove
          </button>
        </Sheet>
      ) : null}
      {removingTask ? (
        <Sheet title="Remove this feeding" onClose={() => setRemoving(null)}>
          <p className="hint">
            Remove {removingTask.title} for this animal? They will not be due at that time. Other animals, and the barn's feeding times, stay as they are.
          </p>
          <button
            type="button"
            className="btn-red"
            onClick={() => {
              onSkippedTaskIds(skippedFeedingIds(chores.map((task) => task.id), [...skippedTaskIds, removingTask.id]))
              setRemoving(null)
            }}
          >
            Remove this feeding
          </button>
        </Sheet>
      ) : null}
      {adding ? (
        <Sheet title="Add a feeding" onClose={() => setAdding(false)}>
          <p className="hint">Bring back a barn feeding time for this animal.</p>
          {removedChores.map((task) => (
            <button
              key={task.id}
              type="button"
              className="btn-clay"
              onClick={() => {
                onSkippedTaskIds(skippedTaskIds.filter((id) => id !== task.id))
                setAdding(false)
              }}
            >
              Add {task.title}
            </button>
          ))}
        </Sheet>
      ) : null}
      {editing ? (
        <FeedingSheet
          title={editing === 'all' ? 'Every feeding' : chores.find((task) => task.id === editing)?.title || 'Feeding'}
          items={items}
          initial={
            editing === 'all'
              ? allPicks ?? defaultFeedingPicks(asMenu(items), null, false)
              : taskPicks[editing] ?? defaultFeedingPicks(asMenu(items), editing, true)
          }
          onClose={() => {
            onDrafts(drafts.filter((draft) => (draft.name ?? draft.text).trim()))
            setEditing(null)
          }}
          onSave={(picks) => {
            if (editing === 'all') onAllPicks(picks)
            else onTaskPicks({ ...taskPicks, [editing]: picks })
            setEditing(null)
          }}
        />
      ) : null}
    </>
  )
}

function MealFields({
  meals,
  canWrite,
  onChange,
}: {
  meals: MealItem[]
  canWrite: boolean
  onChange: (id: string, patch: Partial<Pick<MealItem, 'name' | 'amount' | 'unit'>>) => void
}) {
  if (meals.length === 0) return null
  return (
    <>
      {meals.map((meal) => (
        <div key={meal.id} className="feed-menu-item">
          <input
            className="field"
            value={feedDisplayText(meal.name)}
            aria-label={`${mealSlotLabel(meal)} name`}
            disabled={!canWrite}
            onChange={(event) => onChange(meal.id, { name: withFeedTag(meal.name, event.target.value) })}
          />
          <span className="pill-row">
            <input
              className="field"
              value={meal.amount}
              aria-label={`${feedDisplayText(meal.name)} amount`}
              disabled={!canWrite}
              onChange={(event) => onChange(meal.id, { amount: event.target.value })}
            />
            <input
              className="field"
              value={meal.unit}
              aria-label={`${feedDisplayText(meal.name)} unit`}
              disabled={!canWrite}
              onChange={(event) => onChange(meal.id, { unit: event.target.value })}
            />
          </span>
        </div>
      ))}
    </>
  )
}

function sync(draft: FeedDraft, patch: Partial<Pick<FeedDraft, 'name' | 'amount' | 'kind' | 'photos'>>): FeedDraft {
  const next = { ...draft, ...patch }
  const name = next.name ?? ''
  const amount = next.amount ?? ''
  const kind = (next.kind ?? '') as FeedItemKind | ''
  return { ...next, name, amount, kind, text: name.trim() ? formatFeedLineText({ name, amount, kind }) : '' }
}

function asMenu(drafts: FeedDraft[]): FeedMenuItem[] {
  return drafts.map((draft) => ({
    id: draft.id,
    name: draft.name ?? draft.text,
    amount: draft.amount ?? '',
    kind: (draft.kind ?? '') as FeedItemKind | '',
    photos: [],
    taskIds: draft.taskIds ?? null,
  }))
}

function FeedingSheet({
  title,
  items,
  initial,
  onClose,
  onSave,
}: {
  title: string
  items: FeedDraft[]
  initial: FeedingPick[]
  onClose: () => void
  onSave: (picks: FeedingPick[]) => void
}) {
  const [chosen, setChosen] = useState<Record<string, string>>(() => {
    const next: Record<string, string> = {}
    for (const pick of initial) next[pick.lineId] = pick.amount
    return next
  })
  return (
    <Sheet title={title} onClose={onClose}>
      <p className="hint">Check what goes in this feeding. Leave the amount blank to use the usual amount.</p>
      {items.map((item) => {
        const on = Object.prototype.hasOwnProperty.call(chosen, item.id)
        return (
          <div key={item.id} className="feed-menu-item">
            <label className="water-checked">
              <input
                type="checkbox"
                checked={on}
                onChange={() => {
                  setChosen((current) => {
                    const next = { ...current }
                    if (on) delete next[item.id]
                    else next[item.id] = ''
                    return next
                  })
                }}
              />
              {item.name || 'Item'}
              {item.amount ? ` · ${item.amount}` : ''}
            </label>
            {on ? (
              <input
                className="field"
                enterKeyHint="done"
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    event.currentTarget.blur()
                  }
                }}
                value={chosen[item.id] ?? ''}
                placeholder={item.amount ? `Usual is ${item.amount}` : 'Amount for this feeding'}
                aria-label={`Amount override for ${item.name || 'item'}`}
                onChange={(event) => setChosen((current) => ({ ...current, [item.id]: event.target.value }))}
              />
            ) : null}
          </div>
        )
      })}
      <button
        type="button"
        className="btn-red"
        onClick={() => onSave(Object.entries(chosen).map(([lineId, amount]) => ({ lineId, amount: amount.trim() })))}
      >
        Save
      </button>
    </Sheet>
  )
}

export function menuDrafts(items: FeedMenuItem[]): FeedDraft[] {
  return draftsFromMenu(items)
}
