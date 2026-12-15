import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  firstName,
  latestFeedingCompletionId,
  lowFeedAllowed,
  lowFeedPushText,
  lowFeedReportIds,
  lowFeedSentMessage,
  mergeLowFeedPull,
  mergeLowFeedPicks,
  resolveLowFeedPicks,
  shortFeedLabel,
  LOW_FEED_GAP_MS,
  type LowFeedPick,
} from './lowFeed'
import { FEED_LINE_CAP, FEED_LINE_STARTER, feedLineStacks, planFeedSaves, starterFeedDrafts } from './feedLine'
import type { FeedLine } from './types'

const now = '2026-12-05T12:00:00.000Z'

function line(partial: Partial<FeedLine> & Pick<FeedLine, 'id' | 'text'>): FeedLine {
  return {
    horseId: 'charlie',
    position: 0,
    photos: [],
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

describe('feed lines', () => {
  it('starts with five blank lines and caps at one constant', () => {
    expect(FEED_LINE_CAP).toBe(15)
    expect(FEED_LINE_STARTER).toBe(5)
    expect(starterFeedDrafts([])).toHaveLength(5)
    expect(starterFeedDrafts([line({ id: 'a', text: 'Senior', position: 0 })])).toHaveLength(5)
    const many = Array.from({ length: 8 }, (_, index) => line({ id: `l${index}`, text: `Line ${index}`, position: index }))
    expect(starterFeedDrafts(many)).toHaveLength(8)
    const ui = readFileSync(new URL('../ui/FeedLines.tsx', import.meta.url), 'utf8')
    expect(ui).toContain('Add another line')
    expect(ui).toContain('FEED_LINE_CAP')
    expect(ui).toContain('FeedPhoto')
    expect(ui).toContain('feed-line-input')
    expect(ui).not.toContain('<input')
    expect(ui).not.toContain('15 lines')
    expect(ui).not.toContain('Add photos of the bag')
    expect(feedLineStacks('1 scoop of 12%')).toBe(false)
    expect(feedLineStacks('1 scoop of triple crown senior plus beet pulp')).toBe(true)
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    expect(css).toContain('textarea.field.feed-line-input')
    expect(css).toContain('overflow-wrap: anywhere')
    expect(css).toMatch(/textarea\.field\.feed-line-input \{[^}]*font-size:\s*16px/)
    expect(css).toMatch(/textarea\.field\.feed-line-input \{[^}]*overflow:\s*hidden/)
  })

  it('does not save a blank line and soft-deletes a cleared one', () => {
    const existing = [line({ id: 'keep', text: 'Senior' }), line({ id: 'gone', text: 'Old', position: 1 })]
    const drafts = starterFeedDrafts(existing)
    drafts[0] = { ...drafts[0], text: '1 scoop of 12%' }
    drafts[1] = { ...drafts[1], text: '   ' }
    const saved = planFeedSaves({ horseId: 'charlie', deviceId: 'phone', now, existing, drafts })
    expect(saved.filter((row) => !row.deletedAt).map((row) => row.text)).toEqual(['1 scoop of 12%'])
    expect(saved.find((row) => row.id === 'gone')?.deletedAt).toBe(now)
    expect(saved.filter((row) => !row.deletedAt)).toHaveLength(1)
  })
})

describe('one low-feed id', () => {
  it('uses the banner id for the queued report and drops a synced phantom', () => {
    const ids = lowFeedReportIds('report-b')
    expect(ids).toEqual({ bannerId: 'report-b', queuedReportId: 'report-b' })
    const merged = mergeLowFeedPull({
      local: [{ id: 'phantom-a' }, { id: 'report-b' }],
      remote: [{ id: 'report-b' }],
      pendingReportIds: [],
      pendingClearIds: [],
    })
    expect(merged.map((row) => row.id)).toEqual(['report-b'])
    const waiting = mergeLowFeedPull({
      local: [{ id: 'phantom-a' }],
      remote: [],
      pendingReportIds: ['phantom-a'],
      pendingClearIds: [],
    })
    expect(waiting.map((row) => row.id)).toEqual(['phantom-a'])
    const clearing = mergeLowFeedPull({
      local: [],
      remote: [{ id: 'report-b' }],
      pendingReportIds: [],
      pendingClearIds: ['report-b'],
    })
    expect(clearing).toEqual([])
    const sql = readFileSync(new URL('../../supabase/migrations/20261206100000_clear_low_feed_idempotent.sql', import.meta.url), 'utf8')
    expect(sql.indexOf('if bid is null then')).toBeLessThan(sql.indexOf("raise exception 'not allowed'"))
    expect(sql).toContain('security definer')
    expect(sql).toContain('set search_path = public')
    expect(sql).toContain('grant execute on function public.clear_low_feed(uuid) to authenticated')
  })
})

describe('low feed', () => {
  const charlie = { id: 'c', name: 'Charlie' }
  const maple = { id: 'm', name: 'Maple' }

  it('shortens a scoop line and names each horse', () => {
    expect(shortFeedLabel('1 scoop of 12%')).toBe('12%')
    expect(shortFeedLabel('2 scoops of Senior')).toBe('Senior')
    expect(shortFeedLabel('1/2 flake of alfalfa')).toBe('alfalfa')
    expect(shortFeedLabel('Senior')).toBe('Senior')
    expect(firstName('Alex Morgan')).toBe('Alex')
    const picks: LowFeedPick[] = [
      { horseId: 'c', horseName: 'Charlie', lineId: '1', label: '12%' },
      { horseId: 'c', horseName: 'Charlie', lineId: '2', label: 'Senior' },
      { horseId: 'm', horseName: 'Maple', lineId: '3', label: 'Senior' },
    ]
    expect(lowFeedPushText(picks)).toBe('Charlie: 12%, Senior · Maple: Senior')
  })

  it('uses the saved line and the unlisted fallback', () => {
    const picks = resolveLowFeedPicks(
      [
        { horseId: 'c', lineId: 'line-1', label: 'ignored' },
        { horseId: 'm', lineId: null, label: 'ignored' },
        { horseId: 'other', lineId: null, label: 'nope' },
      ],
      [charlie, maple],
      [{ id: 'line-1', horseId: 'c', text: '1 scoop of 12%' }],
      false,
    )
    expect(picks).toEqual([
      { horseId: 'c', horseName: 'Charlie', lineId: 'line-1', label: '12%' },
      { horseId: 'm', horseName: 'Maple', lineId: null, label: 'Feed (not listed)' },
    ])
  })

  it('merges new lines into the open alert instead of pushing again', () => {
    const nowDate = new Date('2026-12-05T16:00:00.000Z')
    expect(lowFeedAllowed(null, nowDate)).toBe(true)
    expect(lowFeedAllowed(new Date(nowDate.getTime() - LOW_FEED_GAP_MS + 1000).toISOString(), nowDate)).toBe(false)
    expect(lowFeedAllowed(new Date(nowDate.getTime() - LOW_FEED_GAP_MS).toISOString(), nowDate)).toBe(true)
    const merged = mergeLowFeedPicks(
      [{ horseId: 'c', horseName: 'Charlie', lineId: '1', label: '12%' }],
      [
        { horseId: 'c', horseName: 'Charlie', lineId: '1', label: '12%' },
        { horseId: 'c', horseName: 'Charlie', lineId: '2', label: 'Senior' },
      ],
    )
    expect(merged.map((pick) => pick.label)).toEqual(['12%', 'Senior'])
  })

  it('tells the barn who is low, and can use a feeding check-off when one exists', () => {
    const picks: LowFeedPick[] = [{ horseId: 'c', horseName: 'Charlie', lineId: '1', label: 'Grain' }]
    expect(lowFeedSentMessage(picks)).toBe('Sent. Everyone was told Charlie is low on Grain.')
    expect(
      latestFeedingCompletionId(
        [
          { id: 'old', kindSnapshot: 'feeding', date: '2026-12-05', createdAt: '2026-12-05T12:00:00.000Z', deletedAt: null },
          { id: 'new', kindSnapshot: 'feeding', date: '2026-12-05', createdAt: '2026-12-05T18:00:00.000Z', deletedAt: null },
          { id: 'care', kindSnapshot: 'care', date: '2026-12-05', createdAt: '2026-12-05T19:00:00.000Z', deletedAt: null },
        ],
        '2026-12-05',
      ),
    ).toBe('new')
    expect(latestFeedingCompletionId([], '2026-12-05')).toBeNull()
    const today = readFileSync(new URL('../screens/Today.tsx', import.meta.url), 'utf8')
    expect(today).toContain('today-actions')
    expect(today).toContain('Low on feed')
    expect(today).toContain('Log a ride')
    expect(today).toContain('/icons/scoop.png')
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    expect(css).toContain('-webkit-mask-image: url(/icons/scoop.png)')
    expect(css).toContain('mask-image: url(/icons/scoop.png)')
    expect(css).toContain('background-color: currentColor')
  })

  it('sends from the feeding sheet, not the five-minute cron', () => {
    const sheet = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    const picker = readFileSync(new URL('../ui/LowFeedPicker.tsx', import.meta.url), 'utf8')
    const fn = readFileSync(new URL('../../supabase/functions/low-feed/index.ts', import.meta.url), 'utf8')
    const sql = readFileSync(new URL('../../supabase/migrations/20261205200000_feed_lines.sql', import.meta.url), 'utf8')
    const notice = readFileSync(new URL('../ui/LowFeedNotice.tsx', import.meta.url), 'utf8')
    const done = sheet.slice(sheet.indexOf('const HIDDEN_NOTE_CHIPS'), sheet.indexOf('export function UpcomingSheet'))
    expect(done).toContain('>Low feed<')
    expect(done).toContain('LowFeedChooser')
    expect(done).toContain('Stalls cleaned')
    expect(done).toContain('Water filled')
    expect(done).toContain('feed-actions')
    expect(done).toContain("new Set(['low on feed', 'water filled'])")
    expect(sheet).toContain('sendLowFeed')
    expect(sheet).toContain('<LowFeedPicker')
    const today = readFileSync(new URL('../screens/Today.tsx', import.meta.url), 'utf8')
    expect(today).toContain('Low on feed')
    expect(picker).toContain('Whose feed is low?')
    expect(picker).toContain('Feed (not listed)')
    expect(fn).toContain('pushNotificationTitle(barn?.name)')
    expect(fn).toContain('immediateLowFeedPush')
    expect(fn).toContain('lowFeedAllowed')
    expect(fn).toContain('mergeLowFeedPicks')
    expect(fn).toContain('Only a barn member can report low feed.')
    expect(fn).toContain('pushAlertsOpen')
    expect(fn).toContain('publishFeedPicks')
    expect(fn).not.toContain('completion_id')
    expect(sql).toContain('force row level security')
    expect(sql).toContain('feed-photos')
    expect(sql).toContain('revoke delete on table public.feed_lines from authenticated')
    expect(notice).toContain('Got feed')
  })
})
