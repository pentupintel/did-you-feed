import { useState } from 'react'
import { createPortal } from 'react-dom'
import { localDate } from '../domain/dates'
import { isUnlistedFeed, type GotFeedPick } from '../domain/gotFeed'
import type { LowFeedKind } from '../domain/lowFeedTask'
import { profileDisplayName } from '../domain/ownerAccount'
import { recordGotFeed, recordGotRoundBale } from '../data/gotFeed'
import { ROUND_BALE_GOT } from '../domain/roundBale'
import { openLowFeeds, type LowFeedReport } from '../data/lowFeed'
import { useBarn } from '../state/BarnContext'
import { useAuthSession } from '../state/useAuthSession'
import { BackButton } from './chrome'
import { plainTextField } from './plainField'

function lineKey(line: { reportId: string; horseId: string; lineId: string | null }): string {
  return `${line.reportId}:${line.horseId}:${line.lineId ?? ''}`
}

function linesFor(reports: LowFeedReport[], horses: { id: string; type?: string | null }[], kind: LowFeedKind | null) {
  const out: GotFeedPick[] = []
  for (const report of reports) {
    for (const pick of report.picks) {
      const animal = horses.find((horse) => horse.id === pick.horseId)
      const type = animal?.type ?? 'horse'
      if (kind && type !== kind) continue
      out.push({
        reportId: report.id,
        horseId: pick.horseId,
        horseName: pick.horseName,
        lineId: pick.lineId,
        label: pick.label,
      })
    }
  }
  return out
}

type GotFeedProps = {
  kind: LowFeedKind | null
  taskId: string | null
  date: string
  onClose: () => void
}

/** Got feed, from the banner or from the low-feed chore. Back leaves it unsaved. */
export function GotFeed(props: GotFeedProps) {
  return props.kind === 'round_bale' ? <GotRoundBale {...props} /> : <GotFeedLines {...props} />
}

/** Got round bale. Nothing to pick: Back leaves it open, Confirm checks it off. */
function GotRoundBale({ taskId, date, onClose }: GotFeedProps) {
  const { snap } = useBarn()
  const session = useAuthSession()
  const [saving, setSaving] = useState(false)
  const who = profileDisplayName({
    peopleName: snap?.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
    settingsName: snap?.settings.ownerName,
    username: session.username,
  })
  async function confirm() {
    if (saving) return
    setSaving(true)
    try {
      await recordGotRoundBale({ who: who || 'Someone', date: date || localDate(), taskId })
      onClose()
    } finally {
      setSaving(false)
    }
  }
  return createPortal(
    <div className="low-feed-screen" role="dialog" aria-modal="true" aria-label={ROUND_BALE_GOT}>
      <BackButton label="Back" onClick={onClose} />
      <h1>{ROUND_BALE_GOT}</h1>
      <p className="hint">Tap Confirm once the round bale is here. The alert clears for everyone.</p>
      <button type="button" className="btn-red" disabled={saving} onClick={() => void confirm()}>
        {saving ? 'Saving…' : 'Confirm'}
      </button>
    </div>,
    document.body,
  )
}

function GotFeedLines({
  kind,
  taskId,
  date,
  onClose,
}: GotFeedProps) {
  const { snap } = useBarn()
  const session = useAuthSession()
  const reports = openLowFeeds()
  const horses = (snap?.horses ?? []).filter((horse) => !horse.deletedAt)
  const lines = linesFor(reports, horses, kind)
  const shown = lines.length > 0 ? lines : [{ reportId: '', horseId: '', horseName: 'Feed', lineId: null, label: 'Feed (not listed)' }]
  const [picked, setPicked] = useState<Record<string, boolean>>(() => Object.fromEntries(shown.map((line) => [lineKey(line), true])))
  const [custom, setCustom] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const who = profileDisplayName({
    peopleName: snap?.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
    settingsName: snap?.settings.ownerName,
    username: session.username,
  })

  async function confirm() {
    if (saving) return
    const selected = shown
      .filter((line) => picked[lineKey(line)])
      .map((line) => {
        const typed = custom[lineKey(line)]?.trim()
        const label = isUnlistedFeed(line.label) && typed ? typed : line.label
        return { ...line, label }
      })
      .filter((line) => line.label.trim())
    if (selected.length === 0) return
    setSaving(true)
    try {
      await recordGotFeed({
        who: who || 'Someone',
        date: date || localDate(),
        taskId,
        kind,
        selected,
      })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div className="low-feed-screen" role="dialog" aria-modal="true" aria-label="Got feed">
      <BackButton label="Back" onClick={onClose} />
      <h1>Got feed</h1>
      <p className="hint">Which feed did you get?</p>
      {shown.map((line) => {
        const key = lineKey(line)
        const on = Boolean(picked[key])
        return (
          <div key={key}>
            <button
              type="button"
              className={on ? 'feed-choice on' : 'feed-choice'}
              aria-pressed={on}
              onClick={() => setPicked((current) => ({ ...current, [key]: !current[key] }))}
            >
              <span>{line.horseId ? `${line.horseName}: ${line.label}` : line.label}</span>
            </button>
            {on && isUnlistedFeed(line.label) ? (
              <label className="field-wrap">
                <span>What did you get?</span>
                <input
                  className="field"
                  {...plainTextField}
                  name="got-feed-note"
                  enterKeyHint="done"
                  value={custom[key] ?? ''}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.preventDefault()
                  }}
                  onChange={(event) => setCustom((current) => ({ ...current, [key]: event.target.value }))}
                />
              </label>
            ) : null}
          </div>
        )
      })}
      <button type="button" className="btn-red" disabled={saving} onClick={() => void confirm()}>
        {saving ? 'Saving…' : 'Confirm'}
      </button>
    </div>,
    document.body,
  )
}
