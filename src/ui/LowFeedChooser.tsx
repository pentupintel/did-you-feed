import { useState } from 'react'
import { createPortal } from 'react-dom'
import { barnFeedKinds, lowFeedButtonPlan, lowFeedKindLabel, openLowFeedTask, type LowFeedKind } from '../domain/lowFeedTask'
import type { LowFeedPick } from '../domain/lowFeed'
import type { Snapshot } from '../domain/types'
import { BackButton } from './chrome'
import { LowFeedPicker } from './LowFeedPicker'

/** Type, then animal, then that animal's feed lines. Back or Not now saves nothing. */
export function LowFeedChooser({
  snap,
  onCancel,
  onConfirm,
}: {
  snap: Snapshot
  onCancel: () => void
  onConfirm: (kind: LowFeedKind, picks: LowFeedPick[]) => void
}) {
  const animals = snap.horses.filter((horse) => !horse.deletedAt && !horse.archived)
  const plan = lowFeedButtonPlan(barnFeedKinds(animals))
  const [kind, setKind] = useState<LowFeedKind | null>(plan.mode === 'direct' ? plan.kind : null)
  if (!kind && plan.mode === 'choose') {
    return createPortal(
      <div className="low-feed-screen" role="dialog" aria-modal="true" aria-label="Which feed is low?">
        <BackButton label="Back" onClick={onCancel} />
        <p className="hint">Which feed is low?</p>
        <div className="chips">
          {plan.kinds.map((item) => (
            <button
              type="button"
              key={item}
              className={openLowFeedTask(snap.tasks, item, snap.completions) ? 'chip on' : 'chip'}
              onClick={() => setKind(item)}
            >
              {lowFeedKindLabel(item)}
            </button>
          ))}
        </div>
        <button type="button" className="btn-quiet" onClick={onCancel}>
          Not now
        </button>
      </div>,
      document.body,
    )
  }
  if (!kind) return null
  return (
    <LowFeedPicker
      horses={animals}
      lines={(snap.feedLines ?? []).filter((line) => !line.deletedAt)}
      picks={[]}
      onClose={onCancel}
      onConfirm={(picks) => {
        if (picks.length === 0) return
        onConfirm(kind, picks)
      }}
    />
  )
}
