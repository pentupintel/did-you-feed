import { describe, expect, it } from 'vitest'
import { doneNoticeId, noticeSheetRows, openChoreKeys, openNoticeId, visibleNoticeCount, whoFedChoreKey, whoFedDue } from './alerts'
import { buildDemo } from './demo'
import { buildToday } from './schedule'
import type { Completion, Snapshot } from './types'

// Made-up demo barn only.
const now = new Date(2026, 11, 2, 20, 0, 0)

function checkOff(snap: Snapshot, taskId: string, date: string, id: string): Snapshot {
  const task = snap.tasks.find((row) => row.id === taskId)!
  const row: Completion = {
    id, taskId, date, horseIds: [], titleSnapshot: task.title, kindSnapshot: task.kind, horseNamesSnapshot: [],
    waterFilled: false, stallsCleaned: false, chips: [], note: '', doseLogged: false, doseSnapshot: null, medDay: null,
    medTotal: null, personId: null, personNameSnapshot: 'Jordan', createdAt: now.toISOString(), updatedAt: now.toISOString(),
    deletedAt: null, syncStatus: 'synced', deviceId: 'helper-phone',
  } as Completion
  return { ...snap, completions: [...snap.completions, row] }
}

const noteOf = (id: string, kind: string, createdAt = now.toISOString()) => ({ id, kind, createdAt, body: 'x' })

describe('the bell follows the chore', () => {
  const snap = buildDemo(now, 'owner-phone')
  const alerts = whoFedDue(snap, now, [])
  const first = alerts[0]!
  const [taskId, date] = whoFedChoreKey(first.id)!.split(':') as [string, string]
  const notices = alerts.map((item) => ({ id: item.id, kind: 'who_fed', createdAt: now.toISOString() }))
  const view = (s: Snapshot, extra: Partial<Parameters<typeof noticeSheetRows>[0]> = {}) => {
    const lists = buildToday(s, now)
    return noticeSheetRows({
      notices,
      overdue: lists.overdue.map((item) => ({ id: openNoticeId(item.task.id, item.date), dueAt: item.at })),
      dismissed: new Set<string>(),
      now,
      openKeys: openChoreKeys(lists),
      ...extra,
    })
  }

  it('reads the chore out of a WHO FED?? id', () => {
    expect(whoFedChoreKey('who:task-1:2026-12-02:2')).toBe('task-1:2026-12-02')
    expect(whoFedChoreKey('done:abc')).toBeNull()
  })

  it('keeps the alert while the chore is open', () => {
    expect(view(snap).notes.map((n) => n.id)).toContain(first.id)
  })

  it('drops it on its own when someone else checks the chore off, with no clearing on this phone', () => {
    const after = checkOff(snap, taskId, date, 'c1')
    const ids = view(after).notes.map((n) => n.id)
    expect(ids).not.toContain(first.id)
    expect(ids.some((id) => id.startsWith('who:' + taskId + ':' + date + ':'))).toBe(false)
  })

  it('brings it back if the check-off is undone', () => {
    const undone = checkOff(snap, taskId, date, 'c1')
    undone.completions = undone.completions.map((row) => (row.id === 'c1' ? { ...row, deletedAt: now.toISOString() } : row))
    expect(view(undone).notes.map((n) => n.id)).toContain(first.id)
  })

  it('only the chore that was checked off leaves', () => {
    const after = checkOff(snap, taskId, date, 'c1')
    const left = view(after).notes
    const other = alerts.find((a) => !a.id.includes(':' + taskId + ':' + date + ':'))
    if (other) expect(left.map((n) => n.id)).toContain(other.id)
  })

  it('the badge counts needs-attention rows and ignores done notices', () => {
    const lists = buildToday(snap, now)
    const base = {
      notices: [...notices, noteOf('done:c9', 'done'), noteOf('all', 'all_done')],
      overdue: [] as { id: string; dueAt: Date }[],
      dismissed: new Set<string>(),
      now,
      openKeys: openChoreKeys(lists),
    }
    expect(visibleNoticeCount(base)).toBe(Math.min(8, notices.length))
  })

  it('done records never show in the Notices sheet: Fed by, All done for today, water-fill and got-feed', () => {
    const rows = noticeSheetRows({
      notices: [
        noteOf('done:c1', 'done'),
        noteOf('legacy-random', 'done'),
        noteOf('water-off:w1', 'done'),
        noteOf('got-feed-1', 'done'),
        noteOf('a', 'all_done'),
        noteOf('other-kind', 'something_else'),
      ],
      overdue: [], dismissed: new Set<string>(), now,
    })
    expect(rows.notes).toEqual([])
    expect(rows.open).toEqual([])
    expect('recent' in rows).toBe(false)
    expect(doneNoticeId('c1')).toBe('done:c1')
  })

  it('a WHO FED?? notice still shows while its chore is open, even without a saved kind', () => {
    const rows = noticeSheetRows({
      notices: [{ id: first.id, createdAt: now.toISOString() }, noteOf(alerts[1]?.id ?? first.id, 'who_fed')],
      overdue: [], dismissed: new Set<string>(), now,
      openKeys: openChoreKeys(buildToday(snap, now)),
    })
    expect(rows.notes.map((n) => n.id)).toContain(first.id)
  })

  it('WHO FED?? notices still expire after 48 hours', () => {
    const old = noteOf(first.id, 'who_fed', new Date(now.getTime() - 49 * 3600 * 1000).toISOString())
    const rows = noticeSheetRows({ notices: [old], overdue: [], dismissed: new Set<string>(), now })
    expect(rows.notes).toEqual([])
  })
})
