import { useEffect, useState } from 'react'
import { completionActorName } from '../domain/ownerAccount'
import { isManualWaterRun, waterBannerRows, waterOnBanner, waterStartedLabel, type WaterReminderRow } from '../domain/water'
import { listWaterReminders, onWaterReminders, resolveWaterOff } from '../data/waterReminders'
import { useBarn } from '../state/BarnContext'
import { useAuthSession } from '../state/useAuthSession'

function starterName(row: WaterReminderRow, memberName: string | null): string {
  return row.startedBy?.trim() || memberName?.trim() || 'Someone'
}

/** Scroll the running hose into view. A second Water on tap uses this instead of starting another. */
export function focusRunningWater(): void {
  const banner = document.getElementById('water-on-banner')
  banner?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  const button = banner?.querySelector('button')
  if (button instanceof HTMLButtonElement) button.focus()
}

/** One line per open hose reminder. Water's off resolves it with no extra sheet. */
export function WaterFilling() {
  const { snap, canWrite } = useBarn()
  const session = useAuthSession()
  const [rows, setRows] = useState<WaterReminderRow[]>(() => listWaterReminders())
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => onWaterReminders(() => setRows(listWaterReminders())), [])
  const barnId = snap?.settings.barnId
  const mine = rows.filter((row) => !barnId || row.barnId === barnId)
  const open = waterBannerRows(mine)
  if (open.length === 0) return null
  const zone = snap?.settings.timezone || 'America/New_York'
  const actor =
    completionActorName({
      members: snap?.members ?? [],
      userId: session.userId,
      peopleName: snap?.people.find((row) => !row.deletedAt && row.role === 'owner')?.name,
      settingsName: snap?.settings.ownerName,
      username: session.username,
      sessionName: session.name,
    }) || 'Someone'

  return (
    <div className="water-filling">
      {open.map((row) => {
        const memberName = snap?.members?.find((item) => item.userId === row.userId && !item.removedAt)?.name ?? null
        const started = waterStartedLabel(row.startedAt, zone)
        const manual = isManualWaterRun(row)
        return (
          <article key={row.id} id={manual ? 'water-on-banner' : undefined} className="water-filling-line">
            <p>{waterOnBanner(starterName(row, memberName), started)}</p>
            {canWrite ? (
              <button
                type="button"
                className="btn-red"
                disabled={busy === row.id}
                onClick={() => {
                  setBusy(row.id)
                  void resolveWaterOff(row.id, actor).finally(() => setBusy(null))
                }}
              >
                Water's off
              </button>
            ) : null}
          </article>
        )
      })}
    </div>
  )
}
