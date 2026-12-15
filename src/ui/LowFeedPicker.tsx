import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { FeedLine, Horse } from '../domain/types'
import { shortFeedLabel, type LowFeedPick } from '../domain/lowFeed'
import { feedItemLabel, parseFeedLineText } from '../domain/feedMenu'
import { BackButton } from './chrome'
import { FeedPhoto } from './FeedPhoto'

const UNLISTED = 'Feed (not listed)'

/** Pick the horses and the bags that are running low, then confirm. */
export function LowFeedPicker({
  horses,
  lines,
  picks,
  onClose,
  onConfirm,
}: {
  horses: Horse[]
  lines: FeedLine[]
  picks: LowFeedPick[]
  onClose: () => void
  onConfirm: (picks: LowFeedPick[]) => void
}) {
  const [chosen, setChosen] = useState<LowFeedPick[]>(picks)
  const [horseId, setHorseId] = useState<string | null>(null)
  const horse = horses.find((item) => item.id === horseId) ?? null
  const horseLines = lines
    .filter((line) => line.horseId === horseId && !line.deletedAt && line.text.trim())
    .sort((a, b) => a.position - b.position)
  function toggle(pick: LowFeedPick) {
    setChosen((current) =>
      current.some((item) => item.horseId === pick.horseId && item.lineId === pick.lineId)
        ? current.filter((item) => !(item.horseId === pick.horseId && item.lineId === pick.lineId))
        : [...current, pick],
    )
  }
  function selected(lineId: string | null): boolean {
    return chosen.some((item) => item.horseId === horseId && item.lineId === lineId)
  }
  const countFor = (id: string) => chosen.filter((item) => item.horseId === id).length
  return createPortal(
    <div className="low-feed-screen" role="dialog" aria-modal="true" aria-labelledby="low-feed-title">
      <BackButton label="Back" onClick={horse ? () => setHorseId(null) : onClose} />
      {horse ? (
        <>
          <h1 id="low-feed-title">{horse.name}</h1>
          <p className="hint">Tap each line that is running low.</p>
          {horseLines.length === 0 ? (
            <button
              type="button"
              className={selected(null) ? 'feed-choice on' : 'feed-choice'}
              aria-pressed={selected(null)}
              onClick={() => toggle({ horseId: horse.id, horseName: horse.name, lineId: null, label: UNLISTED })}
            >
              {UNLISTED}
            </button>
          ) : (
            horseLines.map((line) => {
              const on = selected(line.id)
              return (
                <div key={line.id} className={on ? 'feed-choice on' : 'feed-choice'}>
                  <button
                    type="button"
                    className="feed-choice-hit"
                    aria-pressed={on}
                    onClick={() =>
                      toggle({
                        horseId: horse.id,
                        horseName: horse.name,
                        lineId: line.id,
                        label: shortFeedLabel(line.text),
                      })
                    }
                  >
                    {feedItemLabel(parseFeedLineText(line.text))}
                  </button>
                  <span className="feed-shots">
                    {line.photos.map((photo) => (
                      <FeedPhoto key={photo.slot} photo={photo} />
                    ))}
                  </span>
                </div>
              )
            })
          )}
        </>
      ) : (
        <>
          <h1 id="low-feed-title">Whose feed is low?</h1>
          {horses.map((item) => (
            <button type="button" key={item.id} className="feed-choice" onClick={() => setHorseId(item.id)}>
              <span>{item.name}</span>
              {countFor(item.id) > 0 ? <span className="count">{countFor(item.id)}</span> : null}
            </button>
          ))}
          {horses.length === 0 ? <p className="hint">Add a horse first, then mark which feed is low.</p> : null}
        </>
      )}
      <button type="button" className="btn-red" onClick={() => onConfirm(chosen)}>
        Confirm
      </button>
    </div>,
    document.body,
  )
}
