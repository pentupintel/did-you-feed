import './pastureFeedings.css'
import { UNSCHEDULED_FEEDING } from '../domain/animalFeeding'
import { feedingByPasture, pastureFeedCount } from '../domain/pastureFeedings'
import { HORSE_COLOR_HEX } from '../domain/types'
import type { AnimalFeeding, FeedLine, Horse, MealItem, Pasture, Task } from '../domain/types'
import { useAnimalPhoto } from './useAnimalPhoto'
import { FeedShots } from './FeedShots'
import { feedingViewItems, photosForShownText, unscheduledViewItems, type FeedViewItem } from './feedPhotoView'

function Thumb({ animal }: { animal: Horse }) {
  const photo = useAnimalPhoto(animal)
  if (photo) return <img className="pf-photo" src={photo} alt="" />
  return <i className="pf-photo" aria-hidden="true" style={{ background: HORSE_COLOR_HEX[animal.color] }} />
}

/**
 * Check-off sheet for a whole-barn feeding in a barn with Pastures on.
 * Same animals and same feed text as "This feeding", grouped by pasture with a photo beside each name.
 */
export function PastureFeedings({
  task,
  horses,
  pastures,
  lines,
  feedings,
  meals = [],
  openHorseIds,
}: {
  task: Task
  horses: Horse[]
  pastures: Pasture[]
  lines: FeedLine[]
  feedings: AnimalFeeding[]
  meals?: MealItem[]
  openHorseIds?: string[]
}) {
  const view = feedingByPasture({ task, animals: horses, pastures, lines, feedings, meals, openHorseIds })
  if (view.groups.length === 0 && view.unscheduled.length === 0) return null
  return (
    <section className="pasture-feed" aria-label="This feeding by pasture">
      {view.groups.length > 0 ? <h3 className="block-label">This feeding, by pasture</h3> : null}
      {view.groups.map((group) => (
        <div key={group.key} className="pasture-group">
          <h4 className="pasture-head">
            {group.label}
            <small>{pastureFeedCount(group.rows.length)}</small>
          </h4>
          <ul className="pf-list">
            {group.rows.map((row) => (
              <li key={row.animal.id} className="pf-row">
                <Thumb animal={row.animal} />
                <span className="pf-copy">
                  <strong>
                    {row.animal.name}
                    {row.fed ? <em className="pf-fed">Done</em> : null}
                  </strong>
                  <PastureItemList items={row.items} view={feedingViewItems({ animal: row.animal, taskId: task.id, lines, feedings, meals })} small />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {view.unscheduled.length > 0 ? (
        <>
          <h3 className="block-label">{UNSCHEDULED_FEEDING}</h3>
          {view.unscheduled.map((row) => (
            <div key={row.animalId}>
              <p className="note-label">{row.name}</p>
              <PastureItemList
                items={row.items}
                view={(() => {
                  const animal = horses.find((item) => item.id === row.animalId)
                  return animal ? unscheduledViewItems({ animal, lines, feedings, meals }) : []
                })()}
              />
            </div>
          ))}
        </>
      ) : null}
    </section>
  )
}

/** Each feed under an animal on the pasture check-off sheet, with its small feed photos when it has any. */
function PastureItemList({ items, view, small = false }: { items: string[]; view: FeedViewItem[]; small?: boolean }) {
  return (
    <>
      {items.map((item, index) => (
        <div key={`${index}:${item}`} className="feed-view-item">
          {small ? <small>{item}</small> : <p className="hint">{item}</p>}
          <FeedShots photos={photosForShownText(item, view, index)} />
        </div>
      ))}
    </>
  )
}
