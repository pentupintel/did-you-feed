import { describe, expect, it } from 'vitest'
import {
  NOTICE_LIFE_MS,
  displayNotice,
  noticeExpired,
  openNoticeId,
  overdueNoticeExpired,
  visibleNoticeCount,
  whoFedDue,
  whoFedIdsToClear,
  whoFedLine,
} from './alerts'
import { formatShort } from './dates'
import { buildDemo } from './demo'

describe('WHO FED limits', () => {
  it('alerts an extra the same way, and stops after two notices', () => {
    const now = new Date(2026, 11, 2, 20, 0, 0)
    const snap = buildDemo(now, 'device')
    const first = whoFedDue(snap, now, [])
    expect(first.some((item) => item.body.includes('Fly spray'))).toBe(true)
    expect(first.length).toBeGreaterThan(0)
    const marks = first.map((item) => item.mark)
    const second = whoFedDue(snap, new Date(now.getTime() + 31 * 60 * 1000), marks)
    expect(second.every((item) => item.id.endsWith(':2'))).toBe(true)
    const done = second.map((item) => item.mark)
    expect(whoFedDue(snap, new Date(now.getTime() + 120 * 60 * 1000), done)).toEqual([])
  })

  it('names the day next to the time, including a stored notice that omitted it', () => {
    const today = '2026-12-03'
    expect(
      whoFedLine({
        title: 'Medication- Bute',
        time: '19:00',
        date: '2026-12-02',
        today,
        reminder: 1,
      }),
    ).toBe('WHO DID THIS? Medication- Bute was due yesterday at 7:00 PM and is still open.')
    expect(
      whoFedLine({
        title: 'Medication- Bute',
        time: '19:00',
        date: '2026-12-02',
        today: '2026-12-04',
        reminder: 1,
      }),
    ).toContain(formatShort('2026-12-02'))
    const stored = displayNotice(
      {
        id: 'who:med-1:2026-12-02:1',
        body: 'WHO FED?? Medication- Bute was due at 7:00 PM and is still open.',
      },
      today,
    )
    expect(stored).toBe('WHO FED?? Medication- Bute was due yesterday at 7:00 PM and is still open.')
  })

  it('drops the WHO FED notice for the day that was checked off', () => {
    const notices = [
      { id: 'who:med-1:2026-12-02:1' },
      { id: 'who:med-1:2026-12-02:2' },
      { id: 'who:med-1:2026-12-03:1' },
      { id: 'done-1' },
    ]
    expect(whoFedIdsToClear(notices, 'med-1', '2026-12-02')).toEqual([
      'who:med-1:2026-12-02:1',
      'who:med-1:2026-12-02:2',
    ])
  })

  it('hides a dismissed or 48-hour-old notice without touching the chore', () => {
    const now = new Date('2026-12-03T11:03:00')
    const due = new Date('2026-12-02T19:00:00')
    const id = openNoticeId('med-1', '2026-12-02')
    expect(overdueNoticeExpired(due, now)).toBe(false)
    expect(overdueNoticeExpired(due, new Date(due.getTime() + NOTICE_LIFE_MS))).toBe(true)
    expect(noticeExpired('2026-12-03T06:00:00', now)).toBe(false)
    expect(noticeExpired('2026-12-01T06:00:00', now)).toBe(true)
    const dismissed = new Set([id])
    expect(
      visibleNoticeCount({
        notices: [{ id: 'who:med-1:2026-12-02:1', createdAt: '2026-12-02T20:00:00' }],
        overdue: [{ id, dueAt: due }],
        dismissed,
        now,
      }),
    ).toBe(1)
    expect(
      visibleNoticeCount({
        notices: [],
        overdue: [{ id, dueAt: due }],
        dismissed,
        now,
      }),
    ).toBe(0)
    const many = Array.from({ length: 9 }, (_, index) => ({
      id: `note-${index}`,
      createdAt: '2026-12-03T10:00:00',
    }))
    expect(
      visibleNoticeCount({
        notices: many,
        overdue: [{ id: 'open-1', dueAt: due }],
        dismissed: new Set<string>(),
        now,
      }),
    ).toBe(9)
  })
})