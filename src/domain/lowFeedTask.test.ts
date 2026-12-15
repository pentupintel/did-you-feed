import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  LOW_FEED_NUDGE_MS,
  barnFeedKinds,
  immediateLowFeedPush,
  lowFeedButtonOn,
  lowFeedButtonPlan,
  lowFeedKindLabel,
  lowFeedNotePlan,
  lowFeedNudgeDue,
  lowFeedNudgeRecipients,
  lowFeedTaskCompleted,
  completionChips,
  noteRequestsLowFeed,
  openLowFeedTask,
  planLowFeedToggle,
} from './lowFeedTask'
import type { Task } from './types'

const now = '2026-12-05T17:00:00.000Z'
const day = 24 * 60 * 60 * 1000

function task(partial: Partial<Task> = {}): Task {
  return {
    id: 't',
    title: 'Low on horse feed',
    kind: 'care',
    horseIds: [],
    time: null,
    startDate: '2026-12-05',
    repeat: { type: 'once' },
    pinToTodayOn: null,
    showOnCalendar: false,
    alerts: true,
    medDays: null,
    dose: null,
    notes: '',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

describe('low feed tasks', () => {
  it('opens one task per feed type and does not duplicate it', () => {
    expect(barnFeedKinds([{ type: 'horse' }, { type: 'pig' }, { type: 'chicken' }, { type: 'goat' }])).toEqual([
      'horse',
      'pig',
      'chicken',
    ])
    const first = planLowFeedToggle({ tasks: [], kind: 'horse', on: true, today: '2026-12-05', now, deviceId: 'phone', id: 'low-1' })
    expect(first.save?.title).toBe('Low on horse feed')
    expect(first.deleteId).toBeNull()
    const again = planLowFeedToggle({
      tasks: [first.save!],
      kind: 'horse',
      on: true,
      today: '2026-12-05',
      now,
      deviceId: 'phone',
      id: 'low-2',
    })
    expect(again.save).toBeNull()
    expect(openLowFeedTask([first.save!], 'pig')).toBeUndefined()
    const off = planLowFeedToggle({ tasks: [first.save!], kind: 'horse', on: false, today: '2026-12-05', now, deviceId: 'phone', id: 'x' })
    expect(off.deleteId).toBe('low-1')
  })

  it('nudges once a day after creation, stops when done, and stays inside a paused barn', () => {
    const created = new Date(now)
    expect(
      lowFeedNudgeDue({
        title: 'Low on chicken feed',
        createdAt: now,
        lastNudgedAt: null,
        deletedAt: null,
        completed: false,
        paused: false,
        now: new Date(created.getTime() + LOW_FEED_NUDGE_MS - 1000),
      }),
    ).toBe(false)
    expect(
      lowFeedNudgeDue({
        title: 'Low on chicken feed',
        createdAt: now,
        lastNudgedAt: null,
        deletedAt: null,
        completed: false,
        paused: false,
        now: new Date(created.getTime() + day),
      }),
    ).toBe(true)
    expect(
      lowFeedNudgeDue({
        title: 'Low on pig feed',
        createdAt: now,
        lastNudgedAt: new Date(created.getTime() + day).toISOString(),
        deletedAt: null,
        completed: false,
        paused: false,
        now: new Date(created.getTime() + day + 60 * 60 * 1000),
      }),
    ).toBe(false)
    expect(
      lowFeedNudgeDue({
        title: 'Low on horse feed',
        createdAt: now,
        lastNudgedAt: null,
        deletedAt: null,
        completed: true,
        paused: false,
        now: new Date(created.getTime() + day),
      }),
    ).toBe(false)
    expect(
      lowFeedNudgeDue({
        title: 'Low on horse feed',
        createdAt: now,
        lastNudgedAt: null,
        deletedAt: null,
        completed: false,
        paused: true,
        now: new Date(created.getTime() + day),
      }),
    ).toBe(false)
    expect(
      lowFeedNudgeDue({
        title: 'Water troughs',
        createdAt: now,
        lastNudgedAt: null,
        deletedAt: null,
        completed: false,
        paused: false,
        now: new Date(created.getTime() + day),
      }),
    ).toBe(false)
  })

  it('never nudges a finished task again, and a new mark starts its own clock', () => {
    const old = task({ id: 'old-horse', createdAt: '2026-12-01T12:00:00.000Z' })
    const doneThreeDaysAgo = [{ taskId: 'old-horse', deletedAt: null, date: '2026-12-02' }]
    expect(lowFeedTaskCompleted('old-horse', doneThreeDaysAgo)).toBe(true)
    const later = new Date('2026-12-08T12:00:00.000Z')
    expect(
      lowFeedNudgeDue({
        title: old.title,
        createdAt: old.createdAt,
        lastNudgedAt: null,
        deletedAt: null,
        completed: lowFeedTaskCompleted(old.id, doneThreeDaysAgo),
        paused: false,
        now: later,
      }),
    ).toBe(false)
    const markedAgain = planLowFeedToggle({
      tasks: [old],
      kind: 'horse',
      on: true,
      today: '2026-12-08',
      now: later.toISOString(),
      deviceId: 'phone',
      id: 'new-horse',
      completions: doneThreeDaysAgo,
    })
    expect(markedAgain.save?.id).toBe('new-horse')
    expect(markedAgain.save?.createdAt).toBe(later.toISOString())
    expect(markedAgain.save?.id).not.toBe(old.id)
    expect(
      lowFeedNudgeDue({
        title: markedAgain.save!.title,
        createdAt: markedAgain.save!.createdAt,
        lastNudgedAt: null,
        deletedAt: null,
        completed: false,
        paused: false,
        now: new Date(later.getTime() + LOW_FEED_NUDGE_MS),
      }),
    ).toBe(true)
    const subs = [
      { barnId: 'barn-a', endpoint: 'a', userId: 'janet' },
      { barnId: 'barn-a', endpoint: 'a', userId: 'john' },
      { barnId: 'barn-b', endpoint: 'b', userId: 'susan' },
    ]
    expect(lowFeedNudgeRecipients(subs, 'barn-a').map((sub) => sub.endpoint)).toEqual(['a'])
    expect(openLowFeedTask([old], 'horse', doneThreeDaysAgo)).toBeUndefined()
  })

  it('counts a flock as one animal type', () => {
    expect(task().title).toBe('Low on horse feed')
    expect(barnFeedKinds([{ type: 'chicken' }])).toEqual(['chicken'])
  })

  it('marks the only feed type directly and asks when the barn has more than one', () => {
    expect(lowFeedButtonPlan(['horse'])).toEqual({ mode: 'direct', kind: 'horse' })
    expect(lowFeedButtonPlan([])).toEqual({ mode: 'direct', kind: 'horse' })
    expect(lowFeedButtonPlan(['horse', 'pig', 'chicken'])).toEqual({
      mode: 'choose',
      kinds: ['horse', 'pig', 'chicken'],
    })
    expect(lowFeedKindLabel('horse')).toBe('Horses')
    expect(lowFeedKindLabel('pig')).toBe('Pigs')
    expect(lowFeedKindLabel('chicken')).toBe('Chickens')
    const open = task()
    expect(lowFeedButtonOn([open], ['horse'], [])).toBe(true)
    expect(lowFeedButtonOn([open], ['pig'], [])).toBe(false)
    const again = planLowFeedToggle({
      tasks: [open],
      kind: 'horse',
      on: true,
      today: '2026-12-05',
      now,
      deviceId: 'phone',
      id: 'another',
      completions: [],
    })
    expect(again.save).toBeNull()
    const sheet = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    const today = readFileSync(new URL('../screens/Today.tsx', import.meta.url), 'utf8')
    const done = sheet.slice(sheet.indexOf('const HIDDEN_NOTE_CHIPS'), sheet.indexOf('export function UpcomingSheet'))
    expect(done).toContain('>Low feed<')
    expect(done).toContain('function LowFeedButton')
    expect(done).toContain('LowFeedChooser')
    expect(done).toContain('sendLowFeed')
    expect(today).toContain('Low on feed')
    expect(today).toContain('LowFeedChooser')
    expect(sheet).not.toContain('LowFeedTypeToggle')
    expect(sheet).not.toContain('Low on horse feed')
    expect(sheet).toContain('Which feed is low?')
    const sender = readFileSync(new URL('../data/lowFeed.ts', import.meta.url), 'utf8')
    expect(sender.indexOf('planLowFeedToggle')).toBeLessThan(sender.indexOf('queueLowFeedReport'))
    expect(sender).toContain('on: true')
  })

  it('pushes once when the task is new, and stays quiet for 30 minutes', () => {
    const at = new Date('2026-12-05T17:00:00.000Z')
    expect(
      immediateLowFeedPush({ created: true, kind: 'horse', reporterName: 'Jimmie French', lastPushedAt: null, now: at }),
    ).toEqual({ push: true, title: 'Low on horse feed', body: 'Reported by Jimmie' })
    expect(immediateLowFeedPush({ created: false, kind: 'horse', reporterName: 'Jimmie', lastPushedAt: null, now: at }).push).toBe(false)
    expect(
      immediateLowFeedPush({
        created: true,
        kind: 'pig',
        reporterName: null,
        lastPushedAt: new Date(at.getTime() - 10 * 60 * 1000).toISOString(),
        now: at,
      }).push,
    ).toBe(false)
    expect(
      immediateLowFeedPush({
        created: true,
        kind: 'chicken',
        reporterName: '',
        lastPushedAt: new Date(at.getTime() - 30 * 60 * 1000).toISOString(),
        now: at,
      }),
    ).toEqual({ push: true, title: 'Low on chicken feed', body: 'Feed is low' })
    const fn = readFileSync(new URL('../../supabase/functions/low-feed/index.ts', import.meta.url), 'utf8')
    expect(fn).toContain('immediateLowFeedPush')
    expect(fn).toContain('readLowFeedKind')
    expect(fn).toContain('alertFeedType')
  })

  it('lets the Low on feed note use the same type choice as the button', () => {
    const labels = ['Limping', 'Low on feed']
    expect(noteRequestsLowFeed(labels)).toBe(true)
    expect(completionChips(labels)).toEqual(['Limping', 'Low on feed'])
    expect(labels).toContain('Low on feed')
    expect(lowFeedNotePlan({ labels, kinds: ['horse'], chosen: null })).toEqual({ step: 'mark', kind: 'horse' })
    expect(lowFeedNotePlan({ labels: ['Ate slow'], kinds: ['horse', 'pig'], chosen: null })).toEqual({ step: 'skip' })
    expect(lowFeedNotePlan({ labels, kinds: ['horse', 'pig', 'chicken'], chosen: null })).toEqual({
      step: 'choose',
      kinds: ['horse', 'pig', 'chicken'],
    })
    expect(lowFeedNotePlan({ labels, kinds: ['horse', 'pig'], chosen: 'pig' })).toEqual({ step: 'mark', kind: 'pig' })
    const open = task()
    const again = planLowFeedToggle({
      tasks: [open],
      kind: 'horse',
      on: true,
      today: '2026-12-05',
      now,
      deviceId: 'phone',
      id: 'another',
      completions: [],
    })
    expect(again.save).toBeNull()
    const sheet = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    const done = sheet.slice(sheet.indexOf('async function onDone'), sheet.indexOf('const noteFeed'))
    expect(done).toContain('chips: labels')
    expect(done).toContain('setPendingLabels(completionChips(labels))')
    expect(done).toContain('lowFeedNotePlan')
    expect(done).toContain('setAskingAnimals(true)')
    expect(done.indexOf("feedPlan.step === 'choose'")).toBeLessThan(done.indexOf("feedPlan.step === 'mark'"))
    expect(done.indexOf("feedPlan.step === 'mark'")).toBeLessThan(done.indexOf('complete('))
    const commit = sheet.slice(sheet.indexOf('async function commitLowFeed'), sheet.indexOf('const noteFeed'))
    expect(commit).toContain('chips: labels')
    expect(commit).toContain('sendLowFeed')
    expect(commit.indexOf('complete(')).toBeLessThan(commit.indexOf('sendLowFeed'))
    expect(sheet).toContain('onCancel={() => setAskingFeed(false)}')
    expect(sheet).toContain('onClose={() => setAskingAnimals(false)}')
  })
})
