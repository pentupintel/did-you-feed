import { FEEDING_FIELDS, UNSCHEDULED_FEEDING, todayFeedingGroups, type AnimalFeedingDraft } from '../domain/animalFeeding'
import type { AnimalFeeding, FeedLine, Horse, MealItem, Task } from '../domain/types'
import { FeedShots } from './FeedShots'
import { feedingViewItems, photosForShownText, unscheduledViewItems } from './feedPhotoView'

export function FeedingTimeEditor({
  chores,
  drafts,
  canWrite,
  onChange,
}: {
  chores: Task[]
  drafts: AnimalFeedingDraft[]
  canWrite: boolean
  onChange: (next: AnimalFeedingDraft[]) => void
}) {
  if (chores.length === 0) return <p className="hint">Add a feeding chore, then fill in what changes.</p>
  function update(taskId: string, key: (typeof FEEDING_FIELDS)[number]['key'], value: string) {
    onChange(drafts.map((draft) => (draft.taskId === taskId ? { ...draft, [key]: value } : draft)))
  }
  return (
    <div className="stack">
      {chores.map((chore) => {
        const draft = drafts.find((item) => item.taskId === chore.id)
        if (!draft) return null
        const filled = FEEDING_FIELDS.filter((field) => draft[field.key].trim())
        return (
          <section key={chore.id} className="clay">
            <h3 className="block-label">{chore.title}</h3>
            {canWrite
              ? FEEDING_FIELDS.map((field) => (
                  <label className="field-wrap" key={field.key}>
                    <span>{field.label}</span>
                    <input
                      className="field"
                      autoComplete="off"
                      value={draft[field.key]}
                      onChange={(event) => update(chore.id, field.key, event.target.value)}
                    />
                  </label>
                ))
              : filled.map((field) => (
                  <p key={field.key}>
                    {field.label}: {draft[field.key].trim()}
                  </p>
                ))}
          </section>
        )
      })}
    </div>
  )
}

export function CheckoffFeeds({
  task,
  horses,
  lines,
  feedings,
  meals = [],
  loading = false,
}: {
  task: Task
  horses: Horse[]
  lines: FeedLine[]
  feedings: AnimalFeeding[]
  meals?: MealItem[]
  loading?: boolean
}) {
  if (loading) {
    return (
      <section>
        <h3 className="block-label">This feeding</h3>
        <p className="hint">Loading…</p>
      </section>
    )
  }
  const groups = todayFeedingGroups({ task, animals: horses, lines, feedings, meals })
  if (groups.feeding.length === 0 && groups.unscheduled.length === 0) return null
  return (
    <section>
      {groups.feeding.length > 0 ? (
        <>
          <h3 className="block-label">This feeding</h3>
          {groups.feeding.map((row) => (
            <div key={row.animalId}>
              <p className="note-label">{row.name}</p>
              <FeedingItemList
                animal={horses.find((animal) => animal.id === row.animalId)}
                taskId={task.id}
                items={row.items}
                lines={lines}
                feedings={feedings}
                meals={meals}
              />
            </div>
          ))}
        </>
      ) : null}
      {groups.unscheduled.length > 0 ? (
        <>
          <h3 className="block-label">{UNSCHEDULED_FEEDING}</h3>
          {groups.unscheduled.map((row) => (
            <div key={row.animalId}>
              <p className="note-label">{row.name}</p>
              <FeedingItemList
                animal={horses.find((animal) => animal.id === row.animalId)}
                taskId={task.id}
                items={row.items}
                lines={lines}
                feedings={feedings}
                meals={meals}
                unscheduled
              />
            </div>
          ))}
        </>
      ) : null}
    </section>
  )
}

/** Each feed on the check-off sheet, with its small feed photos under it when it has any. */
function FeedingItemList({
  animal,
  taskId,
  items,
  lines,
  feedings,
  meals,
  unscheduled = false,
}: {
  animal: Horse | undefined
  taskId: string
  items: string[]
  lines: FeedLine[]
  feedings: AnimalFeeding[]
  meals: MealItem[]
  unscheduled?: boolean
}) {
  const view = !animal
    ? []
    : unscheduled
      ? unscheduledViewItems({ animal, lines, feedings, meals })
      : feedingViewItems({ animal, taskId, lines, feedings, meals })
  return (
    <>
      {items.map((item, index) => (
        <div key={`${index}:${item}`} className="feed-view-item">
          <p className="hint">{item}</p>
          <FeedShots photos={photosForShownText(item, view, index)} />
        </div>
      ))}
    </>
  )
}
