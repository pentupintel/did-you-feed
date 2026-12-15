import { useState } from 'react'
import { createPortal } from 'react-dom'
import { formatClock } from '../domain/dates'
import { firstName, lowFeedPushText } from '../domain/lowFeed'
import type { FeedLine } from '../domain/types'
import type { LowFeedReport } from '../data/lowFeed'
import { BackButton } from './chrome'
import { FeedPhoto } from './FeedPhoto'

function banner(report: LowFeedReport): string {
  return `Feed is low, reported by ${firstName(report.reporterName)} at ${formatClock(report.createdAt)}`
}

/** Open low-feed alerts. Got feed asks which lines were picked up. */
export function LowFeedNotice({
  reports,
  lines,
  onGotFeed,
}: {
  reports: LowFeedReport[]
  lines: FeedLine[]
  onGotFeed: () => void
}) {
  const [open, setOpen] = useState(false)
  if (reports.length === 0) return null
  const items = reports
    .map((report) => report.body || lowFeedPushText(report.picks))
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="low-feed-banner">
      <button type="button" className="low-feed-open" onClick={() => setOpen(true)}>
        {reports.map((report) => (
          <p key={report.id}>{banner(report)}</p>
        ))}
        {items ? <p className="low-feed-items">{items}</p> : null}
      </button>
      <button type="button" className="btn-clay" onClick={onGotFeed}>
        Got feed
      </button>
      {open
        ? createPortal(
            <div className="low-feed-screen" role="dialog" aria-modal="true" aria-labelledby="low-feed-bags">
              <BackButton label="Back" onClick={() => setOpen(false)} />
              <h1 id="low-feed-bags">Low feed</h1>
              {reports.map((report) => (
                <div key={report.id}>
                  <p className="hint">{banner(report)}</p>
                  {report.picks.map((pick) => {
                    const line = pick.lineId ? lines.find((item) => item.id === pick.lineId) : null
                    return (
                      <div className="feed-choice" key={`${report.id}:${pick.horseId}:${pick.lineId ?? 'none'}`}>
                        <span className="feed-choice-text">
                          {pick.horseName}: {pick.label}
                        </span>
                        {line && line.photos.length > 0 ? (
                          <span className="feed-shots">
                            {line.photos.map((photo) => (
                              <FeedPhoto key={photo.slot} photo={photo} />
                            ))}
                          </span>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              ))}
              <button type="button" className="btn-clay" onClick={onGotFeed}>
                Got feed
              </button>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
