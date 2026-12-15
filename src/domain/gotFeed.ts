import { lowFeedKindFromTitle, type LowFeedKind } from './lowFeedTask'
import { ROUND_BALE_GOT } from './roundBale'

export interface GotFeedPick {
  reportId: string
  horseId: string
  horseName: string
  lineId: string | null
  label: string
}

export interface GotFeedReport {
  id: string
  picks: { horseId: string; horseName: string; lineId: string | null; label: string }[]
}

const UNLISTED = 'feed (not listed)'

export function isUnlistedFeed(label: string): boolean {
  return label.trim().toLowerCase() === UNLISTED
}

/** A report clears only when every one of its lines was picked. */
export function planGotFeed(input: { reports: GotFeedReport[]; selected: GotFeedPick[] }): {
  clearReportIds: string[]
  animals: { id: string; name: string }[]
  feeds: string[]
} {
  const selected = input.selected.filter((line) => line.horseId && line.label.trim())
  const clearReportIds = input.reports
    .filter((report) => {
      const picks = report.picks.filter((pick) => pick.horseId)
      if (picks.length === 0) return false
      return picks.every((pick) =>
        selected.some(
          (line) =>
            line.reportId === report.id &&
            line.horseId === pick.horseId &&
            (line.lineId ?? null) === (pick.lineId ?? null),
        ),
      )
    })
    .map((report) => report.id)
  const animals: { id: string; name: string }[] = []
  const feeds: string[] = []
  for (const line of selected) {
    const name = line.horseName.trim() || 'Horse'
    if (!animals.some((animal) => animal.id === line.horseId)) animals.push({ id: line.horseId, name })
    const feed = line.label.trim()
    if (feed && !feeds.some((item) => item.toLowerCase() === feed.toLowerCase())) feeds.push(feed)
  }
  return { clearReportIds, animals, feeds }
}

/** The Done today clock is the confirm time, not an earlier check-off. */
export function gotFeedClock(createdAt: string, updatedAt?: string | null): string {
  if (updatedAt && updatedAt > createdAt) return updatedAt
  return createdAt
}

/** The title names what was picked up. Who and the clock stay on the next line. */
export function gotFeedTitle(input: { animals: string[]; feeds: string[] }): string {
  const animals = input.animals.map((name) => name.trim()).filter(Boolean)
  const feeds = input.feeds.map((name) => name.trim()).filter(Boolean)
  const what = animals.length ? animals.join(', ') : feeds.join(', ')
  return what ? `Got feed · ${what}` : 'Got feed'
}

export function gotFeedWhoLine(who: string, when: string): string {
  return `${who.trim() || 'Someone'} · ${when.trim()}`
}

export function gotFeedTodayLine(input: { animals: string[]; feeds: string[]; who: string; when: string }): string {
  return `${gotFeedTitle(input)}\n${gotFeedWhoLine(input.who, input.when)}`
}

export function gotFeedNoticeLine(input: { who: string; animals: string[]; feeds: string[] }): string {
  const animals = input.animals.filter(Boolean).join(', ') || 'the barn'
  const feeds = input.feeds.filter(Boolean).join(', ')
  return feeds ? `${input.who} got feed for ${animals} (${feeds}).` : `${input.who} got feed for ${animals}.`
}

export function gotFeedCompletionLine(input: {
  title: string
  animals: string[]
  feeds: string[]
  who: string
  when: string
}): string | null {
  const kind = lowFeedKindFromTitle(input.title)
  if (!kind) return null
  if (kind === 'round_bale') return ROUND_BALE_GOT
  const animals = input.animals.filter((name) => name && name !== 'Whole barn' && name !== 'All horses')
  return gotFeedTitle({ animals, feeds: input.feeds })
}

/** A round bale is for the whole barn. The line under it is what was filled in, or Barn when nothing was. */
export function roundBaleNames(notes?: string | null): string {
  return notes?.trim() || 'Barn'
}

export function reportedAnimalNames(
  reports: GotFeedReport[],
  horses: { id: string; name: string; type?: string | null }[],
  kind: LowFeedKind,
): string[] {
  const names: string[] = []
  for (const report of reports) {
    for (const pick of report.picks) {
      const animal = horses.find((horse) => horse.id === pick.horseId)
      const type = animal?.type ?? 'horse'
      if (type !== kind) continue
      const name = (pick.horseName || animal?.name || '').trim()
      if (name && !names.includes(name)) names.push(name)
    }
  }
  return names
}
