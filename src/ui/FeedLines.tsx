import { useLayoutEffect, useRef } from 'react'
import {
  canAddFeedLine,
  emptyFeedDraft,
  feedLineStacks,
  FEED_LINE_CAP,
  FEED_LINE_STARTER,
  FEED_PHOTO_CAP,
  type FeedDraft,
} from '../domain/feedLine'
import { FeedPhoto } from './FeedPhoto'

function FeedLineField({
  value,
  placeholder,
  label,
  onChange,
}: {
  value: string
  placeholder: string
  label: string
  onChange: (value: string) => void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value])
  return (
    <textarea
      ref={ref}
      className="field feed-line-input"
      rows={1}
      autoComplete="off"
      value={value}
      placeholder={placeholder}
      aria-label={label}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

/** The horse's feed bags. Five lines are ready to fill. Empty ones are not saved. */
export function FeedLinesEditor({
  drafts,
  canWrite,
  onChange,
}: {
  drafts: FeedDraft[]
  canWrite: boolean
  onChange: (next: FeedDraft[]) => void
}) {
  const shown = canWrite ? drafts : drafts.filter((line) => line.text.trim())
  if (!canWrite && shown.length === 0) return null
  function update(index: number, next: FeedDraft) {
    onChange(drafts.map((line, i) => (i === index ? next : line)))
  }
  function move(index: number, dir: -1 | 1) {
    const next = index + dir
    if (next < 0 || next >= drafts.length) return
    const copy = drafts.slice()
    const [row] = copy.splice(index, 1)
    copy.splice(next, 0, row)
    onChange(copy)
  }
  function remove(index: number) {
    if (drafts.length > FEED_LINE_STARTER) {
      onChange(drafts.filter((_, i) => i !== index))
      return
    }
    const current = drafts[index]
    if (!current) return
    onChange(drafts.map((line, i) => (i === index ? { ...emptyFeedDraft(), id: line.id } : line)))
  }
  return (
    <section className="feed-lines">
      <h2 className="block-label">Feed</h2>
      {shown.map((line, index) => (
        <div className={feedLineStacks(line.text) ? 'feed-line is-long' : 'feed-line'} key={line.id}>
          <div className="feed-line-main">
            <div className="feed-line-copy">
              <span className="feed-num">{index + 1}</span>
              {canWrite ? (
                <FeedLineField
                  value={line.text}
                  placeholder={index === 0 ? '1 scoop of 12%' : 'What they get'}
                  label={`Feed line ${index + 1}`}
                  onChange={(text) => update(index, { ...line, text })}
                />
              ) : (
                <p className="feed-text">{line.text}</p>
              )}
            </div>
            <div className="feed-shots">
              {Array.from({ length: FEED_PHOTO_CAP }, (_, slotIndex) => (
                <FeedPhoto
                  key={slotIndex}
                  photo={line.photos[slotIndex]}
                  onPick={
                    canWrite
                      ? (dataUrl) => {
                          const photos = line.photos.slice() as FeedDraft['photos']
                          photos[slotIndex] = dataUrl ? { dataUrl, path: null } : null
                          update(index, { ...line, photos })
                        }
                      : undefined
                  }
                />
              ))}
            </div>
          </div>
          {canWrite ? (
            <div className="feed-line-actions">
              <button type="button" className="btn-quiet" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Move line ${index + 1} up`}>
                Up
              </button>
              <button type="button" className="btn-quiet" disabled={index === drafts.length - 1} onClick={() => move(index, 1)} aria-label={`Move line ${index + 1} down`}>
                Down
              </button>
              <button type="button" className="btn-quiet" onClick={() => remove(index)} aria-label={`Remove line ${index + 1}`}>
                Remove
              </button>
            </div>
          ) : null}
        </div>
      ))}
      {canWrite && canAddFeedLine(drafts.length) ? (
        <button type="button" className="btn-clay" onClick={() => onChange([...drafts, emptyFeedDraft()])}>
          Add another line
        </button>
      ) : null}
      {canWrite ? <p className="hint">{FEED_LINE_CAP} lines at most. A blank line is not saved.</p> : null}
    </section>
  )
}
