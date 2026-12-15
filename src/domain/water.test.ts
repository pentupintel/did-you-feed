import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  WATER_FOLLOWUPS,
  WATER_QUESTION,
  WATER_REMINDER_MS,
  isWaterTroughsTitle,
  waterReminderBlockedByCompletion,
  missingWaterChoreTitles,
  waterAnswerEffect,
  waterAlertsTheBarn,
  waterBarnNotice,
  waterFollowupText,
  waterPushBody,
  waterPushDue,
  waterPushRecipients,
  waterReminderDue,
  waterUnansweredAdvance,
  isWaterFinishedLine,
  canStartWaterOn,
  waterBannerRows,
  waterFillingLine,
  waterOnBanner,
  waterOnPromptTask,
  waterOnReminderDraft,
  waterReminderCancelledByCompletion,
  waterFinishedLine,
  waterOffLine,
  shouldAutoOpenWaterPrompt,
  waterOffActivity,
  waterAnsweredAt,
  waterStillPending,
  type WaterReminderRow,
} from './water'

const now = new Date('2026-12-05T15:00:00.000Z')

function reminder(partial: Partial<WaterReminderRow> = {}): WaterReminderRow {
  return {
    id: 'r1',
    barnId: 'barn',
    userId: 'user',
    taskId: 'task',
    date: '2026-12-05',
    dueAt: '2026-12-05T15:00:00.000Z',
    step: 1,
    sentAt: null,
    answeredAt: null,
    deletedAt: null,
    ...partial,
  }
}

describe('water off stays answered while the save is queued', () => {
  it('keeps the local time when the server row is still open and a resolve is pending', () => {
    expect(
      waterAnsweredAt({ localAnsweredAt: '2026-12-06T09:00:00.000Z', serverAnsweredAt: null, resolvePending: true }),
    ).toBe('2026-12-06T09:00:00.000Z')
    expect(
      waterAnsweredAt({ localAnsweredAt: '2026-12-06T09:00:00.000Z', serverAnsweredAt: null, resolvePending: false }),
    ).toBeNull()
  })
})

describe('the fourth water notice goes to the whole barn', () => {
  const phone = 'https://push.example/starter'
  const helper = 'https://push.example/helper'
  const subs = [
    { barnId: 'barn', userId: 'caroline', endpoint: phone, p256dh: 'a', auth: 'a' },
    { barnId: 'barn', userId: 'caroline', endpoint: phone, p256dh: 'a', auth: 'a' },
    { barnId: 'barn', userId: 'john', endpoint: helper, p256dh: 'b', auth: 'b' },
    { barnId: 'other', userId: 'susan', endpoint: 'https://push.example/other', p256dh: 'c', auth: 'c' },
  ]

  it('keeps steps 1 to 3 with the person who started the water', () => {
    expect(waterAlertsTheBarn(1)).toBe(false)
    expect(waterAlertsTheBarn(3)).toBe(false)
    expect(waterPushRecipients(subs, { barnId: 'barn', userId: 'caroline', step: 2 }).map((sub) => sub.endpoint)).toEqual([phone])
    expect(waterPushBody({ step: 2, taskTitle: 'Water troughs', startedLabel: '4:00 PM', startedBy: 'Caroline' })).toBe(
      'Did you turn the water off??',
    )
  })

  it('on step 4 tells everyone in the barn, including who started it, once per phone', () => {
    expect(waterAlertsTheBarn(4)).toBe(true)
    expect(waterAlertsTheBarn(5)).toBe(true)
    expect(waterPushRecipients(subs, { barnId: 'barn', userId: 'caroline', step: 4 }).map((sub) => sub.endpoint)).toEqual([
      phone,
      helper,
    ])
    expect(waterBarnNotice({ taskTitle: '', startedLabel: '4:00 PM', startedBy: 'Caroline', fromChore: false })).toBe(
      "The water's still running. Caroline turned it on at 4:00 PM. Can someone turn it off?",
    )
    expect(waterBarnNotice({ taskTitle: 'Water troughs', startedLabel: '4:00 PM', startedBy: 'Caroline', fromChore: true })).toBe(
      "The water's still running at Water troughs. Caroline turned it on at 4:00 PM. Can someone turn it off?",
    )
    expect(waterPushBody({ step: 4, taskTitle: 'Water trough', startedLabel: '4:00 PM', startedBy: 'Caroline', fromChore: true })).toBe(
      "The water's still running at Water trough. Caroline turned it on at 4:00 PM. Can someone turn it off?",
    )
    expect(waterPushBody({ step: 1, taskTitle: 'Water trough', startedLabel: '4:00 PM', startedBy: 'Caroline', fromChore: true })).toBe(
      'Is the water still running?',
    )
    expect(waterPushBody({ step: 3, taskTitle: '', startedLabel: '4:00 PM', startedBy: 'Caroline' })).toBe(
      'Is the water STILL on?!',
    )
  })
})

describe('water chores', () => {
  it('adds both chores once, and does not bring back a removed one', () => {
    expect(missingWaterChoreTitles([])).toEqual(['Water bucket', 'Water trough'])
    expect(missingWaterChoreTitles([{ title: 'Water bucket' }])).toEqual(['Water trough'])
    expect(missingWaterChoreTitles([{ title: ' water   troughs ' }, { title: 'Water bucket' }])).toEqual([])
    expect(missingWaterChoreTitles([{ title: 'Water buckets' }])).toEqual(['Water trough'])
    expect(isWaterTroughsTitle('WATER TROUGHS')).toBe(true)
    expect(isWaterTroughsTitle('Water trough')).toBe(true)
    expect(isWaterTroughsTitle('Water bucket')).toBe(false)
    expect(waterReminderBlockedByCompletion('Water troughs', true)).toBe(true)
    expect(waterReminderBlockedByCompletion('Evening feed', true)).toBe(false)
    expect(waterReminderBlockedByCompletion('Evening feed', false)).toBe(false)
  })

  it('completes on Yes, waits 15 minutes on No, and does nothing on dismiss', () => {
    expect(waterAnswerEffect('yes', now)).toEqual({ complete: true, schedule: false, dueAt: null, step: null })
    expect(waterAnswerEffect('dismiss', now)).toEqual({ complete: false, schedule: false, dueAt: null, step: null })
    const no = waterAnswerEffect('no', now)
    expect(no.complete).toBe(false)
    expect(no.schedule).toBe(true)
    expect(no.step).toBe(1)
    expect(new Date(no.dueAt ?? '').getTime() - now.getTime()).toBe(WATER_REMINDER_MS)
    expect(waterReminderDue(now).toISOString()).toBe('2026-12-05T15:15:00.000Z')
  })

  it('pushes the reminder once, and skips it after a Yes from someone else', () => {
    expect(waterPushDue({ reminder: reminder(), now, completed: false })).toBe(true)
    expect(waterPushDue({ reminder: reminder({ dueAt: '2026-12-05T15:16:00.000Z' }), now, completed: false })).toBe(false)
    expect(waterPushDue({ reminder: reminder({ sentAt: now.toISOString() }), now, completed: false })).toBe(false)
    expect(waterPushDue({ reminder: reminder({ answeredAt: now.toISOString() }), now, completed: false })).toBe(false)
    expect(waterPushDue({ reminder: reminder({ deletedAt: now.toISOString() }), now, completed: false })).toBe(false)
    expect(waterPushDue({ reminder: reminder(), now, completed: true })).toBe(false)
  })

  it('escalates the follow-up, repeats the last line, and stops on Yes', () => {
    expect(WATER_FOLLOWUPS.map((_, index) => waterFollowupText(index + 1))).toEqual([...WATER_FOLLOWUPS])
    expect(waterFollowupText(5)).toBe(WATER_FOLLOWUPS[3])
    expect(WATER_QUESTION).toBe('Did you turn the water off?')
    expect(waterAnswerEffect('no', now, null).step).toBe(1)
    expect(waterAnswerEffect('no', now, 1).step).toBe(2)
    expect(waterAnswerEffect('no', now, 2).step).toBe(3)
    expect(waterAnswerEffect('no', now, 3).step).toBe(4)
    expect(waterAnswerEffect('no', now, 4).step).toBe(4)
    const sent = reminder({ step: 1, sentAt: '2026-12-05T15:00:00.000Z' })
    expect(waterUnansweredAdvance(sent, new Date('2026-12-05T15:14:00.000Z'))).toBeNull()
    expect(waterUnansweredAdvance(sent, new Date('2026-12-05T15:15:00.000Z'))).toEqual({
      step: 2,
      dueAt: '2026-12-05T15:15:00.000Z',
    })
    expect(waterUnansweredAdvance(reminder({ step: 4, sentAt: '2026-12-05T15:00:00.000Z' }), new Date('2026-12-05T15:15:00.000Z'))?.step).toBe(4)
    const later = new Date(now.getTime() + WATER_REMINDER_MS)
    expect(waterAnswerEffect('yes', now).schedule).toBe(false)
    expect(waterUnansweredAdvance(reminder({ step: 3, sentAt: now.toISOString(), answeredAt: now.toISOString() }), later)).toBeNull()
    expect(waterUnansweredAdvance(reminder({ step: 3, sentAt: now.toISOString(), deletedAt: now.toISOString() }), later)).toBeNull()
  })

  it('keeps the five-minute cron and asks the question from the done tap', () => {
    const schedule = readFileSync(new URL('../../supabase/schedule-alerts.sql', import.meta.url), 'utf8')
    const dispatch = readFileSync(new URL('../../supabase/functions/dispatch-alerts/index.ts', import.meta.url), 'utf8')
    const sql = readFileSync(new URL('../../supabase/migrations/20261205180000_water_troughs.sql', import.meta.url), 'utf8')
    const ui = readFileSync(new URL('../ui/WaterOff.tsx', import.meta.url), 'utf8')
    expect(schedule).toContain("'*/5 * * * *'")
    expect(dispatch).toContain('water_reminders')
    expect(dispatch).toContain('planWaterFollowup')
    expect(dispatch).toContain('waterPushBody')
    expect(dispatch).toContain('waterPushRecipients')
    expect(dispatch).toContain(".is('answered_at', null)")
    const config = readFileSync(new URL('../../supabase/config.toml', import.meta.url), 'utf8')
    const dispatchConfig = config.slice(config.indexOf('[functions.dispatch-alerts]'), config.indexOf('[functions.create-checkout-session]'))
    expect(dispatchConfig).toContain('verify_jwt = false')
    expect(dispatch).toContain('settleWaterPush')
    expect(sql).toContain('step integer')
    expect(sql).toContain('force row level security')
    expect(sql).not.toContain('Water troughs')
    expect(sql).not.toContain('Water bucket')
    expect(sql).toContain('revoke delete on table public.water_reminders from authenticated')
    expect(ui).toContain('WATER_QUESTION')
    const filling = readFileSync(new URL('../ui/WaterFilling.tsx', import.meta.url), 'utf8')
    const today = readFileSync(new URL('../screens/Today.tsx', import.meta.url), 'utf8')
    expect(filling).toContain('waterBannerRows')
    expect(filling).toContain('waterOnBanner')
    expect(filling).toContain("Water's off")
    expect(filling).not.toContain('waterFinishedLine')
    expect(today).toContain('isWaterFinishedLine')
    expect(today).toContain('/icons/rider.png')
    expect(today).toContain('Water on')
    expect(today).toContain('Running…')
    expect(ui).toContain('askWaterLeftOn')
    expect(ui).toContain('waterReminderBlockedByCompletion')
    const sheet = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    const done = sheet.slice(sheet.indexOf('export function DoneSheet'), sheet.indexOf('export function UpcomingSheet'))
    expect(done).toContain('Water filled')
    expect(done).toContain("item.task.kind === 'feeding' && water) askWaterLeftOn(item)")
    expect(done).toContain('Stalls cleaned')
    expect(done).toContain('feed-actions')
    expect(done).toContain('<Sheet')
    expect(readFileSync(new URL('../ui/chrome.tsx', import.meta.url), 'utf8')).toContain('<BackButton label="Back"')
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
    expect(app).toContain('askWaterOff(item)')
    expect(ui).toContain('>Yes<')
    expect(waterFinishedLine({
      title: 'Water troughs',
      onLabel: '4:00 PM',
      onBy: 'Janet',
      offLabel: '4:35 PM',
      offBy: 'John',
    })).toBe('Water troughs: on 4:00 PM by Janet, off 4:35 PM by John')
    expect(isWaterFinishedLine('Water troughs: on 4:00 PM by Janet, off 4:35 PM by John')).toBe(true)
    expect(waterFillingLine('Caroline', '8:11 PM')).toBe('Water still filling — started 8:11 PM by Caroline')
    expect(waterOffActivity('Caroline', '8:24 PM')).toBe('Caroline turned the water off (8:24 PM)')
    expect(waterStillPending({ answeredAt: null, deletedAt: null })).toBe(true)
    expect(waterStillPending({ answeredAt: '2026-12-06T01:24:00.000Z', deletedAt: null })).toBe(false)
    const running = { id: 'on', answeredAt: null, deletedAt: null }
    const filled = { id: 'off', answeredAt: '2026-12-06T17:06:00.000Z', deletedAt: null }
    const removed = { id: 'gone', answeredAt: null, deletedAt: '2026-12-06T17:00:00.000Z' }
    expect(waterBannerRows([filled, running, removed]).map((row) => row.id)).toEqual(['on'])
    expect(dispatch).toContain(".is('answered_at', null)")
    const card = readFileSync(new URL('../ui/WaterFilling.tsx', import.meta.url), 'utf8')
    expect(card).toContain("Water's off")
    expect(card).not.toContain('role="dialog"')
    const barn = readFileSync(new URL('../../supabase/migrations/20261206054000_water_off_for_barn.sql', import.meta.url), 'utf8')
    expect(barn).toContain('resolve_water_reminder')
    expect(barn).toContain('is_member(barn_id)')
    expect(ui).toContain('>No<')
  })

  it('writes the on and off line when Yes is tapped on the follow-up', () => {
    expect(
      waterOffLine({
        title: 'Water troughs',
        startedAt: '2026-12-06T11:53:00.000Z',
        startedBy: 'Janet',
        dueAt: '2026-12-06T12:08:00.000Z',
        who: 'Janet',
        now: new Date('2026-12-06T13:55:00.000Z'),
        zone: 'America/New_York',
      }),
    ).toBe('Water troughs: on 6:53 AM by Janet, off 8:55 AM by Janet')
    const closed = {
      id: 'r1',
      deletedAt: null,
      answeredAt: null,
      sentAt: null,
      dueAt: '2026-12-06T12:00:00.000Z',
    }
    const later = new Date('2026-12-06T13:55:00.000Z')
    expect(shouldAutoOpenWaterPrompt(closed, new Set(['r1']), later)).toBe(false)
    expect(shouldAutoOpenWaterPrompt(closed, new Set(), later)).toBe(true)
    expect(shouldAutoOpenWaterPrompt({ ...closed, sentAt: '2026-12-06T13:00:00.000Z' }, new Set(), later)).toBe(false)
    const ui = readFileSync(new URL('../ui/WaterOff.tsx', import.meta.url), 'utf8')
    const finish = ui.slice(ui.indexOf('async function finish'), ui.indexOf('if (!prompt) return null'))
    const yes = finish.slice(finish.indexOf('if (effect.complete)'), finish.indexOf('if (!effect.schedule'))
    expect(yes).toContain('resolveWaterOff')
    expect(yes).not.toContain('cancelWaterReminders')
    expect(yes).not.toContain('answerWaterReminder')
    expect(finish).toContain('dismissed.current.set')
    expect(ui).toContain('waterPromptStillDismissed')
    expect(ui).toContain('shouldAutoOpenWaterPrompt')
    expect(ui).toContain('aria-label="Close"')
    expect(ui).toContain('<BackButton label="Back"')
    const reminders = readFileSync(new URL('../data/waterReminders.ts', import.meta.url), 'utf8')
    expect(reminders.indexOf('markWaterAnswered')).toBeLessThan(reminders.indexOf('await completeTask'))
    expect(reminders).toContain('cancelKeys')
    const context = readFileSync(new URL('../state/BarnContext.tsx', import.meta.url), 'utf8')
    const completeAt = context.indexOf('complete: async (taskId')
    const complete = context.slice(completeAt, context.indexOf('undoCompletion: (id)'))
    expect(complete.indexOf('markWaterAnswered')).toBeLessThan(complete.indexOf('completeTask'))
    expect(complete.indexOf('completeTask')).toBeLessThan(complete.indexOf('cancelWaterReminders'))
  })

  it('starts one hose from Water on, with no chore, and keeps reminding until it is off', () => {
    const started = new Date('2026-12-06T16:00:00.000Z')
    const draft = waterOnReminderDraft({
      id: 'run',
      barnId: 'barn',
      userId: 'helper',
      date: '2026-12-06',
      now: started,
      startedBy: 'Fred',
    })
    expect(draft.taskId).toBe('')
    expect(draft.step).toBe(1)
    expect(draft.startedBy).toBe('Fred')
    expect(new Date(draft.dueAt).getTime() - started.getTime()).toBe(WATER_REMINDER_MS)
    expect(waterAlertsTheBarn(1)).toBe(false)
    expect(waterAlertsTheBarn(3)).toBe(false)
    expect(waterAlertsTheBarn(4)).toBe(true)
    expect(canStartWaterOn([draft], 'barn')).toBe(false)
    expect(canStartWaterOn([{ ...draft, answeredAt: '2026-12-06T17:00:00.000Z' }], 'barn')).toBe(true)
    expect(canStartWaterOn([draft], 'other-barn')).toBe(true)
    expect(waterOnBanner('Fred', '11:00 AM')).toBe('Water is on, started 11:00 AM by Fred')
    expect(waterOnPromptTask('2026-12-06').id).toBe('')
    expect(waterOnPromptTask('2026-12-06').alerts).toBe(false)
    expect(
      waterReminderCancelledByCompletion({
        taskId: '',
        barnId: 'barn',
        date: '2026-12-06',
        completions: [{ barnId: 'barn', taskId: '', date: '2026-12-06', deletedAt: null }],
      }),
    ).toBe(false)
    expect(
      waterReminderCancelledByCompletion({
        taskId: 'trough',
        barnId: 'barn',
        date: '2026-12-06',
        completions: [{ barnId: 'barn', taskId: 'trough', date: '2026-12-06', deletedAt: null }],
      }),
    ).toBe(true)
    const reminders = readFileSync(new URL('../data/waterReminders.ts', import.meta.url), 'utf8')
    const start = reminders.slice(reminders.indexOf('export function startWaterOn'), reminders.indexOf('export function pendingWaterReminder'))
    expect(start).toContain('canStartWaterOn')
    expect(start).toContain('waterOnReminderDraft')
    expect(start).not.toContain('saveTask')
    expect(reminders).toContain('recordWaterFill')
    const migration = readFileSync(new URL('../../supabase/migrations/20261206180000_water_on_without_task.sql', import.meta.url), 'utf8')
    expect(migration).toContain('alter column task_id drop not null')
    expect(migration).not.toContain('create table')
    const dispatch = readFileSync(new URL('../../supabase/functions/dispatch-alerts/index.ts', import.meta.url), 'utf8')
    expect(dispatch).toContain('waterReminderCancelledByCompletion')
    expect(dispatch).toContain('fromChore')
    expect(dispatch).not.toContain("item.reminder.taskId ? '' : 'Water trough'")
    const today = readFileSync(new URL('../screens/Today.tsx', import.meta.url), 'utf8')
    expect(today).toContain('today-actions')
    expect(today).toContain('startWaterOn')
    expect(today).toContain('completionActorName')
    expect(today).toContain('/icons/rider.png')
  })
})
