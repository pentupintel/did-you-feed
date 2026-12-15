import { dayWord, formatTime, localDate } from './dates'
import { whoFedMessage } from './whoFedCopy'
import { buildToday } from './schedule'
import { roundBaleTail } from './roundBale'
import type { TodayLists } from './schedule'
import type { AlertMark, Snapshot } from './types'

const HOUR = 60 * 60 * 1000
export const NOTICE_LIFE_MS = 48 * HOUR

export function openNoticeId(taskId: string, date: string): string {
  return `open:${taskId}:${date}`
}

/** A saved notice leaves the sheet 48 hours after it was created. */
export function noticeExpired(createdAt: string, now: Date): boolean {
  const created = new Date(createdAt).getTime()
  if (!Number.isFinite(created)) return false
  return now.getTime() - created >= NOTICE_LIFE_MS
}

/** A Still open row leaves the sheet 48 hours after the chore was due. */
export function overdueNoticeExpired(dueAt: Date, now: Date): boolean {
  return now.getTime() - dueAt.getTime() >= NOTICE_LIFE_MS
}

/** Done notices only record what happened. They never show in the Notices sheet or count on the bell. */
export function isInfoNotice(notice: { kind?: string }): boolean {
  return notice.kind === 'done' || notice.kind === 'all_done'
}

/** "taskId:date" for every chore that is still open. */
export function openChoreKeys(lists: Pick<TodayLists, 'overdue' | 'feeding' | 'care' | 'other' | 'extras'>): Set<string> {
  const keys = new Set<string>()
  for (const item of [...lists.overdue, ...lists.feeding, ...lists.care, ...lists.other, ...lists.extras]) {
    keys.add(item.task.id + ':' + item.date)
  }
  return keys
}

/** The chore a WHO FED?? notice is about, as "taskId:date". Other notices return null. */
export function whoFedChoreKey(id: string): string | null {
  const match = id.match(whoId)
  return match ? (match[1] ?? '') + ':' + (match[2] ?? '') : null
}

/** A done notice made by a check-off carries that completion's id. */
export function doneNoticeId(completionId: string): string {
  return 'done:' + completionId
}

/**
 * The bell and the sheet use this list.
 * - notes: WHO FED?? notices. With openKeys given, a notice leaves as soon as its chore is no longer open,
 *   whoever checked it off and whichever phone they used. If the check-off is undone it comes back.
 * - open: Still open rows, which come from the chores themselves.
 * Done notices (Fed by, All done for today, water-fill and got-feed records) never show here.
 * Extra saved notices past the first eight stay off both.
 */
export function noticeSheetRows<N extends { id: string; createdAt: string; kind?: string }, O extends { id: string; dueAt: Date }>(input: {
  notices: readonly N[]
  overdue: readonly O[]
  dismissed: ReadonlySet<string>
  now: Date
  openKeys?: ReadonlySet<string>
}): { notes: N[]; open: O[] } {
  const fresh = input.notices.filter((notice) => !input.dismissed.has(notice.id) && !noticeExpired(notice.createdAt, input.now))
  const notes = fresh
    .filter((notice) => !isInfoNotice(notice))
    .filter((notice) => {
      const key = whoFedChoreKey(notice.id)
      return key === null || !input.openKeys || input.openKeys.has(key)
    })
    .filter((notice) => notice.kind === undefined || notice.kind === 'who_fed' || whoFedChoreKey(notice.id) !== null)
    .slice(0, 8)
  const open = input.overdue.filter(
    (item) => !input.dismissed.has(item.id) && !overdueNoticeExpired(item.dueAt, input.now),
  )
  return { notes, open }
}

/** The bell badge. Needs-attention rows only. */
export function visibleNoticeCount(input: {
  notices: readonly { id: string; createdAt: string; kind?: string }[]
  overdue: readonly { id: string; dueAt: Date }[]
  dismissed: ReadonlySet<string>
  now: Date
  openKeys?: ReadonlySet<string>
}): number {
  const rows = noticeSheetRows(input)
  return rows.notes.length + rows.open.length
}

export interface WhoFedNotice {
  id: string
  body: string
  taskId: string
  mark: AlertMark
}

/** In-app WHO FED?? at one hour late, then once more 30 minutes later. Never a third. A chore with alerts off stays quiet. */
export function whoFedDue(snap: Snapshot, now: Date, marks: AlertMark[]): WhoFedNotice[] {
  const lists = buildToday(snap, now)
  const open = [...lists.overdue, ...lists.feeding, ...lists.care, ...lists.other, ...lists.extras].filter(
    (item) => item.task.alerts !== false,
  )
  const out: WhoFedNotice[] = []
  const ordered = [...open].sort((a, b) => a.at.getTime() - b.at.getTime())
  for (const item of ordered) {
    if (now.getTime() < item.at.getTime() + HOUR) continue
    const key = `${item.task.id}:${item.date}`
    const mark = marks.find((row) => row.id === key) ?? { id: key, sent: 0, lastAt: '' }
    if (mark.sent >= 2) continue
    const ready = mark.sent === 0 || now.getTime() >= new Date(mark.lastAt).getTime() + 30 * 60 * 1000
    if (!ready) continue
    const next = mark.sent + 1
    out.push({
      id: `who:${key}:${next}`,
      taskId: item.task.id,
      body:
        whoFedLine({
          title: item.task.title,
          kind: item.task.kind,
          time: item.task.time,
          date: item.date,
          today: localDate(now),
          reminder: next === 1 ? 1 : 2,
        }) + roundBaleTail(item.task),
      mark: { id: key, sent: next, lastAt: now.toISOString() },
    })
  }
  return out
}

export function whoFedLine(input: {
  title: string
  kind?: string | null
  time: string | null
  date: string
  today: string
  reminder: 1 | 2
}): string {
  const when = `${dayWord(input.date, input.today)} at ${formatTime(input.time)}`
  return whoFedMessage({ title: input.title, kind: input.kind, when, reminder: input.reminder })
}

const whoId = /^who:(.+):(\d{4}-\d{2}-\d{2}):(\d+)$/

/** Older notices were saved without the day. The id still has the chore date. */
export function displayNotice(notice: { id: string; body: string }, today: string): string {
  const match = notice.id.match(whoId)
  if (!match) return notice.body
  const date = match[2] ?? ''
  const word = dayWord(date, today)
  if (notice.body.includes(`due ${word}`) || notice.body.includes(`Due ${word}`)) return notice.body
  const withDay = notice.body.replace(
    /was due at (\d{1,2}:\d{2} [AP]M)/,
    `was due ${word} at $1`,
  )
  if (withDay !== notice.body) return withDay
  return `${notice.body} Due ${word}.`
}

/** WHO FED rows for this chore and day. Checking it off removes these. */
export function whoFedIdsToClear(notices: readonly { id: string }[], taskId: string, date: string): string[] {
  const prefix = `who:${taskId}:${date}:`
  return notices.filter((notice) => notice.id.startsWith(prefix)).map((notice) => notice.id)
}
