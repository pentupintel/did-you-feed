import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { whoFedLine } from './alerts'
import { pushAlertsOpen } from './billing'
import { occursOn } from './schedule'
import type { Task } from './types'
import { pushAlertsOpen as gateOpen } from '../../supabase/functions/_shared/billingGate'
import { cronSecretMatches } from '../../supabase/functions/_shared/cronSecret'
import {
  animalSkipsPushFeeding,
  choreStillOpen,
  planWhoFedPushes,
  taskOccursOn,
  whoFedBody,
  zonedDue,
  type PushTask,
} from '../../supabase/functions/_shared/whoFedPush'
import { formatFeedPicks } from './feedMenu'

function task(patch: Partial<Task> & Pick<Task, 'startDate' | 'repeat' | 'kind'>): Task {
  return {
    id: 'task-1',
    title: 'Morning feed',
    horseIds: [],
    time: '07:00',
    pinToTodayOn: null,
    showOnCalendar: false,
    alerts: true,
    medDays: null,
    dose: null,
    notes: '',
    endDate: null,
    spanDays: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...patch,
  }
}

function pushTask(row: Task): PushTask {
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    time: row.time,
    alerts: row.alerts,
    deletedAt: row.deletedAt,
    startDate: row.startDate,
    endDate: row.endDate ?? null,
    spanDays: row.spanDays ?? null,
    medDays: row.medDays,
    repeat: row.repeat,
    horseIds: row.horseIds,
  }
}

const enabled = new Date('2026-12-01T00:00:00.000Z')

describe('barn clock', () => {
  it('puts 7:00 AM Eastern on the right UTC instant, including daylight time', () => {
    expect(zonedDue('2026-12-03', '07:00', 'America/New_York').toISOString()).toBe('2026-12-03T12:00:00.000Z')
    expect(zonedDue('2026-07-03', '07:00', 'America/New_York').toISOString()).toBe('2026-07-03T11:00:00.000Z')
  })
})

describe('chore occurrence', () => {
  const samples = [
    task({ kind: 'feeding', startDate: '2026-12-01', repeat: { type: 'daily' } }),
    task({ kind: 'feeding', startDate: '2026-12-03', repeat: { type: 'once' } }),
    task({ kind: 'care', startDate: '2026-12-01', endDate: '2026-12-02', repeat: { type: 'daily' } }),
    task({ kind: 'care', startDate: '2026-12-01', repeat: { type: 'weekdays', days: [1, 3, 5] } }),
    task({ kind: 'med', startDate: '2026-12-01', medDays: 3, repeat: { type: 'daily' } }),
    task({ kind: 'other', startDate: '2026-12-01', spanDays: 2, repeat: { type: 'daily' } }),
    task({ kind: 'feeding', startDate: '2026-12-04', repeat: { type: 'daily' } }),
  ]
  const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']

  it('matches the Today list for repeat, start, end, span, and medicine days', () => {
    for (const row of samples) {
      for (const day of days) {
        expect(taskOccursOn(pushTask(row), day)).toBe(occursOn(row, day))
      }
    }
  })
})

describe('WHO FED push plan', () => {
  const daily = pushTask(task({ kind: 'feeding', startDate: '2026-12-01', repeat: { type: 'daily' }, time: '07:00' }))
  const at = (iso: string) => new Date(iso)

  function plan(now: string, patch: Partial<Parameters<typeof planWhoFedPushes>[0]> = {}) {
    return planWhoFedPushes({
      now: at(now),
      timeZone: 'America/New_York',
      alertsEnabledAt: enabled,
      tasks: [daily],
      animals: [],
      completions: [],
      marks: [],
      ...patch,
    })
  }

  it('sends the first alert an hour late and the second thirty minutes later, never a third', () => {
    expect(plan('2026-12-03T12:30:00.000Z')).toEqual([])
    const first = plan('2026-12-03T13:05:00.000Z')
    expect(first.map((item) => item.alertNumber)).toEqual([1])
    expect(first[0]?.body).toBe('WHO FED?? Morning feed was due today at 7:00 AM and is still open.')
    expect(first[0]?.body).toBe(
      whoFedLine({ title: 'Morning feed', time: '07:00', date: '2026-12-03', today: '2026-12-03', reminder: 1 }),
    )
    expect(whoFedBody({ title: 'Morning feed', time: '07:00', date: '2026-12-03', today: '2026-12-03', reminder: 1 })).toBe(first[0]?.body)
    const tooSoon = plan('2026-12-03T13:20:00.000Z', {
      marks: [{ taskId: 'task-1', date: '2026-12-03', alertNumber: 1, sentAt: '2026-12-03T13:05:00.000Z' }],
    })
    expect(tooSoon).toEqual([])
    const second = plan('2026-12-03T13:40:00.000Z', {
      marks: [{ taskId: 'task-1', date: '2026-12-03', alertNumber: 1, sentAt: '2026-12-03T13:05:00.000Z' }],
    })
    expect(second.map((item) => item.alertNumber)).toEqual([2])
    expect(second[0]?.body).toBe(
      whoFedLine({ title: 'Morning feed', time: '07:00', date: '2026-12-03', today: '2026-12-03', reminder: 2 }),
    )
    const third = plan('2026-12-03T14:20:00.000Z', {
      marks: [
        { taskId: 'task-1', date: '2026-12-03', alertNumber: 1, sentAt: '2026-12-03T13:05:00.000Z' },
        { taskId: 'task-1', date: '2026-12-03', alertNumber: 2, sentAt: '2026-12-03T13:40:00.000Z' },
      ],
    })
    expect(third).toEqual([])
  })

  it('does not reach back more than four hours or before alerts were enabled', () => {
    expect(plan('2026-12-03T17:00:00.000Z')).toEqual([])
    expect(plan('2026-12-03T13:05:00.000Z', { alertsEnabledAt: at('2026-12-03T12:30:00.000Z') })).toEqual([])
    expect(plan('2026-12-03T13:05:00.000Z', { alertsEnabledAt: at('2026-12-03T12:00:00.000Z') })).toHaveLength(1)
  })

  it('alerts an extra, and skips a finished chore, a quiet chore, and a day the repeat does not include', () => {
    expect(
      plan('2026-12-03T13:05:00.000Z', {
        completions: [{ taskId: 'task-1', date: '2026-12-03', horseIds: [], deletedAt: null }],
      }),
    ).toEqual([])
    expect(plan('2026-12-03T13:05:00.000Z', { tasks: [{ ...daily, kind: 'extra', alerts: true }] })).toHaveLength(1)
    expect(plan('2026-12-03T13:05:00.000Z', { tasks: [{ ...daily, alerts: false }] })).toEqual([])
    expect(
      plan('2026-12-03T13:05:00.000Z', {
        tasks: [{ ...daily, repeat: { type: 'weekdays', days: [0] } }],
      }),
    ).toEqual([])
    expect(
      plan('2026-12-03T13:05:00.000Z', {
        tasks: [{ ...daily, horseIds: ['maple', 'cinder'] }],
        animals: [
          { id: 'maple', deletedAt: null, archived: false },
          { id: 'cinder', deletedAt: null, archived: false },
        ],
        completions: [{ taskId: 'task-1', date: '2026-12-03', horseIds: ['maple'], deletedAt: null }],
      }),
    ).toHaveLength(1)
  })

  it('does not push when the only unchecked animals skipped that feeding', () => {
    const evening = { ...daily, id: 'evening', title: 'Evening feed', time: '17:00' }
    const charlie = { id: 'charlie', deletedAt: null, archived: false, feedByTime: true }
    const maple = { id: 'maple', deletedAt: null, archived: false, feedByTime: false }
    const skipped = { horseId: 'charlie', taskId: 'evening', grain: formatFeedPicks([], true), deletedAt: null }
    const animals = [charlie, maple]
    expect(animalSkipsPushFeeding(charlie, 'evening', [skipped])).toBe(true)
    expect(animalSkipsPushFeeding({ ...charlie, feedByTime: false }, 'evening', [skipped])).toBe(false)
    expect(animalSkipsPushFeeding(charlie, 'evening', [{ ...skipped, deletedAt: '2026-12-06T00:00:00.000Z' }])).toBe(false)
    expect(animalSkipsPushFeeding(charlie, 'morning', [skipped])).toBe(false)
    expect(choreStillOpen(evening, animals, [{ taskId: 'evening', date: '2026-12-03', horseIds: ['maple'], deletedAt: null }], '2026-12-03', [skipped])).toBe(false)
    expect(choreStillOpen(evening, animals, [], '2026-12-03', [skipped])).toBe(true)
    expect(choreStillOpen(evening, [charlie], [], '2026-12-03', [skipped])).toBe(false)
    expect(
      plan('2026-12-03T23:05:00.000Z', {
        tasks: [evening],
        animals,
        completions: [{ taskId: 'evening', date: '2026-12-03', horseIds: ['maple'], deletedAt: null }],
        feedings: [skipped],
      }),
    ).toEqual([])
    expect(
      plan('2026-12-03T23:05:00.000Z', {
        tasks: [evening],
        animals: [charlie],
        feedings: [skipped],
      }),
    ).toEqual([])
  })
})

describe('cron secret', () => {
  it('accepts only the full secret', () => {
    expect(cronSecretMatches('barn-clock', 'barn-clock')).toBe(true)
    expect(cronSecretMatches('barn-clock', 'barn-cloc')).toBe(false)
    expect(cronSecretMatches('barn-clock-extra', 'barn-clock')).toBe(false)
    expect(cronSecretMatches('', 'barn-clock')).toBe(false)
    expect(cronSecretMatches('barn-clock', '')).toBe(false)
  })
})

describe('alert wiring', () => {
  it('keeps the schedule free of the service role key and matches the billing gate', () => {
    const schedule = readFileSync(new URL('../../supabase/schedule-alerts.sql', import.meta.url), 'utf8')
    const dispatch = readFileSync(new URL('../../supabase/functions/dispatch-alerts/index.ts', import.meta.url), 'utf8')
    const notify = readFileSync(new URL('../../supabase/functions/notify-barn/index.ts', import.meta.url), 'utf8')
    const config = readFileSync(new URL('../../supabase/config.toml', import.meta.url), 'utf8')
    const migration = readFileSync(new URL('../../supabase/migrations/20261203140000_alert_dispatch.sql', import.meta.url), 'utf8')
    const push = readFileSync(new URL('../../supabase/migrations/20261202240000_push_subscriptions.sql', import.meta.url), 'utf8')
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    const app = readFileSync(new URL('../state/BarnContext.tsx', import.meta.url), 'utf8')
    expect(schedule).toContain("name = 'dyf_cron_secret'")
    expect(schedule).toContain('vault.decrypted_secrets')
    expect(schedule).toContain('x-cron-secret')
    expect(schedule.toLowerCase()).not.toContain('service_role')
    expect(schedule).not.toContain('YOUR_SERVICE_ROLE_KEY')
    expect(dispatch).toContain('x-cron-secret')
    expect(dispatch).toContain('dry_run')
    expect(dispatch).toContain('ignoreDuplicates: true')
    expect(notify).toContain('pushTargets')
    expect(notify).toContain('excludeUserId: userId')
    expect(dispatch).toContain('pushTargets')
    expect(config).toContain('[functions.dispatch-alerts]')
    expect(config).toContain('verify_jwt = false')
    expect(config).toContain('[functions.notify-barn]')
    expect(migration).toContain('timezone')
    expect(migration).toContain('alert_marks_once')
    expect(push).toContain('device_label')
    expect(app).toContain('queueBarnPush(row.id)')
    expect(remote).toContain('flushBarnPushes()')
    expect(remote).toContain("invoke('notify-barn'")
    const december = new Date('2026-12-03T17:00:00.000Z')
    const sample = { deleted: false, enforce: false, hasRow: false, status: null, currentPeriodEnd: null, now: december }
    expect(gateOpen(sample)).toBe(pushAlertsOpen(sample))
    expect(gateOpen({ ...sample, status: 'canceled', hasRow: true, currentPeriodEnd: '2026-12-01T00:00:00.000Z' })).toBe(false)
  })
})
