import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { whoFedDue } from './alerts'
import {
  CHORE_ALERTS_HINT_OFF,
  CHORE_ALERTS_HINT_ON,
  CHORE_ALERTS_LABEL,
  choreAlertsHint,
  choreAlertsValue,
  showChoreAlertsSwitch,
} from './choreAlerts'
import { addDays, localDate } from './dates'
import { buildDemo } from './demo'
import { buildToday, dotsForDate } from './schedule'
import type { Task } from './types'
import { planWhoFedPushes, type PushTask } from '../../supabase/functions/_shared/whoFedPush'

const now = new Date(2026, 11, 2, 20, 0, 0)

function chore(alerts: boolean): Task {
  const today = localDate(now)
  return {
    id: alerts ? 'loud-feed' : 'quiet-feed',
    title: alerts ? 'Noon hay' : 'Quiet noon hay',
    kind: 'feeding',
    horseIds: [],
    time: '12:00',
    startDate: addDays(today, -1),
    endDate: null,
    repeat: { type: 'daily' },
    pinToTodayOn: null,
    showOnCalendar: true,
    alerts,
    medDays: null,
    dose: null,
    notes: '',
    createdAt: '',
    updatedAt: '',
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'd',
  }
}

describe('Send WHO FED?? alerts switch', () => {
  it('is for owners and co-owners only', () => {
    expect(showChoreAlertsSwitch('owner')).toBe(true)
    expect(showChoreAlertsSwitch(null)).toBe(true)
    expect(showChoreAlertsSwitch('helper', true)).toBe(true)
    expect(showChoreAlertsSwitch('helper')).toBe(false)
    expect(showChoreAlertsSwitch('helper', false)).toBe(false)
    expect(showChoreAlertsSwitch('sitter')).toBe(false)
  })

  it('saves the owner pick, keeps the old value for a helper, and starts new chores on', () => {
    expect(choreAlertsValue({ canChoose: true, chosen: false, existing: { alerts: true } })).toBe(false)
    expect(choreAlertsValue({ canChoose: true, chosen: true, existing: { alerts: false } })).toBe(true)
    expect(choreAlertsValue({ canChoose: false, chosen: true, existing: { alerts: false } })).toBe(false)
    expect(choreAlertsValue({ canChoose: false, chosen: false, existing: { alerts: true } })).toBe(true)
    expect(choreAlertsValue({ canChoose: false, chosen: false, existing: null })).toBe(true)
  })

  it('uses plain words that change with the switch', () => {
    expect(CHORE_ALERTS_LABEL).toBe('Send WHO FED?? alerts')
    expect(choreAlertsHint(true)).toBe(CHORE_ALERTS_HINT_ON)
    expect(choreAlertsHint(false)).toBe(CHORE_ALERTS_HINT_OFF)
    expect(CHORE_ALERTS_HINT_OFF).toMatch(/No WHO FED\?\? alert/)
    expect(CHORE_ALERTS_HINT_OFF + CHORE_ALERTS_HINT_ON).not.toMatch(/family/i)
  })

  it('a feeding chore with alerts off is not missed, not red, and gets no in-app WHO FED??', () => {
    const base = buildDemo(now, 'device')
    const today = localDate(now)
    const quiet = { ...base, tasks: [chore(false)], completions: [] }
    const loud = { ...base, tasks: [chore(true)], completions: [] }
    expect(buildToday(quiet, now).overdue.map((item) => item.task.id)).not.toContain('quiet-feed')
    expect(buildToday(loud, now).overdue.map((item) => item.task.id)).toContain('loud-feed')
    expect(dotsForDate(quiet, addDays(today, -1), today)).not.toContain('red')
    expect(dotsForDate(loud, addDays(today, -1), today)).toContain('red')
    expect(whoFedDue(quiet, now, []).length).toBe(0)
    expect(whoFedDue(loud, now, []).length).toBeGreaterThan(0)
  })

  it('the server push plan skips a chore with alerts off', () => {
    const push: PushTask = {
      id: 'p1',
      title: 'Morning feed',
      kind: 'feeding',
      time: '07:00',
      alerts: true,
      deletedAt: null,
      startDate: '2026-12-01',
      endDate: null,
      spanDays: null,
      medDays: null,
      repeat: { type: 'daily' },
      horseIds: [],
    } as PushTask
    const input = {
      now: new Date('2026-12-03T13:05:00.000Z'),
      timeZone: 'America/New_York',
      alertsEnabledAt: new Date('2026-11-01T00:00:00.000Z'),
      animals: [],
      completions: [],
      marks: [],
    }
    expect(planWhoFedPushes({ ...input, tasks: [push] })).toHaveLength(1)
    expect(planWhoFedPushes({ ...input, tasks: [{ ...push, alerts: false }] })).toEqual([])
  })

  it('the push cron reads the alerts column, and the sheet shows the switch only to owners', () => {
    const dispatch = readFileSync('supabase/functions/dispatch-alerts/index.ts', 'utf8')
    expect(dispatch).toMatch(/select\('id, barn_id, title, time, kind, alerts,/)
    expect(dispatch).toMatch(/alerts: row\.alerts !== false/)
    const sheets = readFileSync('src/ui/sheets.tsx', 'utf8')
    expect(sheets).toMatch(/\{alertsSwitch \? \(\s*<SwitchRow label=\{CHORE_ALERTS_LABEL\}/)
    expect(sheets).toMatch(/alerts: choreAlertsValue\(\{ canChoose: alertsSwitch, chosen: alertsOn, existing: existingTask \}\)/)
    const remote = readFileSync('src/data/remote.ts', 'utf8')
    expect(remote).toMatch(/alerts: row\.alerts,/)
  })
})
