import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hashOnAppOpen } from './gate'
import {
  appointmentOpenUrl,
  appointmentReminderBody,
  barnInstant,
  planAppointmentReminders,
  type AppointmentForReminder,
} from './appointmentReminders'

const zone = 'America/New_York'

function event(partial: Partial<AppointmentForReminder> = {}): AppointmentForReminder {
  return {
    id: 'vet-1',
    name: 'Farrier',
    date: '2026-12-10',
    time: '14:00',
    animals: ['Charlie'],
    ...partial,
  }
}

describe('appointment reminders', () => {
  it('sends a timed appointment 72 hours and 24 hours before, in the barn zone', () => {
    expect(barnInstant('2026-12-10', '14:00', zone).toISOString()).toBe('2026-12-10T19:00:00.000Z')
    expect(barnInstant('2026-07-10', '14:00', zone).toISOString()).toBe('2026-07-10T18:00:00.000Z')
    const early = planAppointmentReminders({
      now: new Date('2026-12-07T19:00:00.000Z'),
      timeZone: zone,
      events: [event()],
      sent: [],
    })
    expect(early.map((item) => item.kind)).toEqual(['3day'])
    expect(early[0]?.body).toBe('Reminder: Farrier for Charlie is in 3 days, Thu, Dec 10 at 2:00 PM.')
    expect(early[0]?.url).toBe(appointmentOpenUrl('2026-12-10'))
    const tomorrow = planAppointmentReminders({
      now: new Date('2026-12-09T19:00:00.000Z'),
      timeZone: zone,
      events: [event()],
      sent: [],
    })
    expect(tomorrow.map((item) => item.kind)).toEqual(['24hour'])
    expect(tomorrow[0]?.body).toBe('Tomorrow: Farrier for Charlie at 2:00 PM.')
  })

  it('uses 9:00 AM barn time for an all-day appointment and drops the clock', () => {
    expect(barnInstant('2026-12-07', '09:00', zone).toISOString()).toBe('2026-12-07T14:00:00.000Z')
    expect(barnInstant('2026-07-07', '09:00', zone).toISOString()).toBe('2026-07-07T13:00:00.000Z')
    const winter = planAppointmentReminders({
      now: new Date('2026-12-07T14:00:00.000Z'),
      timeZone: zone,
      events: [event({ time: null, animals: ['Charlie', 'Daisy'] })],
      sent: [],
    })
    expect(winter.map((item) => item.kind)).toEqual(['3day'])
    expect(winter[0]?.sendAt).toBe('2026-12-07T14:00:00.000Z')
    expect(winter[0]?.body).toBe('Reminder: Farrier for Charlie, Daisy is in 3 days, Thu, Dec 10.')
    const summer = planAppointmentReminders({
      now: new Date('2026-07-09T13:00:00.000Z'),
      timeZone: zone,
      events: [event({ date: '2026-07-10', time: null, animals: [] })],
      sent: [],
    })
    expect(summer[0]?.kind).toBe('24hour')
    expect(summer[0]?.body).toBe('Tomorrow: Farrier.')
  })

  it('skips a reminder that is already more than two hours late, and still sends the later one', () => {
    const late = planAppointmentReminders({
      now: new Date('2026-12-07T22:30:00.000Z'),
      timeZone: zone,
      events: [event()],
      sent: [],
    })
    expect(late).toEqual([])
    const next = planAppointmentReminders({
      now: new Date('2026-12-09T19:30:00.000Z'),
      timeZone: zone,
      events: [event()],
      sent: [],
    })
    expect(next.map((item) => item.kind)).toEqual(['24hour'])
  })

  it('does not send twice, skips a deleted appointment, and re-arms when the date moves', () => {
    const sent = [{ eventId: 'vet-1', kind: '24hour' as const, eventDate: '2026-12-10', eventTime: '14:00' }]
    expect(
      planAppointmentReminders({
        now: new Date('2026-12-09T19:00:00.000Z'),
        timeZone: zone,
        events: [event()],
        sent,
      }),
    ).toEqual([])
    expect(
      planAppointmentReminders({
        now: new Date('2026-12-09T19:00:00.000Z'),
        timeZone: zone,
        events: [event({ deletedAt: '2026-12-01T00:00:00.000Z' })],
        sent: [],
      }),
    ).toEqual([])
    expect(
      planAppointmentReminders({
        now: new Date('2026-12-09T19:00:00.000Z'),
        timeZone: zone,
        events: [event({ remind: false })],
        sent: [],
      }),
    ).toEqual([])
    const moved = planAppointmentReminders({
      now: new Date('2026-12-11T19:00:00.000Z'),
      timeZone: zone,
      events: [event({ date: '2026-12-12' })],
      sent,
    })
    expect(moved.map((item) => item.kind)).toEqual(['24hour'])
    expect(moved[0]?.eventDate).toBe('2026-12-12')
  })

  it('keeps the spring-forward hour and opens the calendar day from the notice', () => {
    expect(barnInstant('2026-03-09', '10:00', zone).toISOString()).toBe('2026-03-09T14:00:00.000Z')
    const aroundTheChange = planAppointmentReminders({
      now: new Date('2026-03-08T14:00:00.000Z'),
      timeZone: zone,
      events: [event({ date: '2026-03-09', time: '10:00', animals: [] })],
      sent: [],
    })
    expect(aroundTheChange[0]?.kind).toBe('24hour')
    expect(aroundTheChange[0]?.sendAt).toBe('2026-03-08T14:00:00.000Z')
    expect(aroundTheChange[0]?.body).toBe('Tomorrow: Farrier at 10:00 AM.')
    expect(appointmentReminderBody({
      kind: '3day',
      name: 'Vet',
      animals: [],
      dayLabel: 'Thu, Dec 10',
      timeLabel: null,
    })).toBe('Reminder: Vet is in 3 days, Thu, Dec 10.')
    expect(hashOnAppOpen('#/calendar/2026-12-10', true, true)).toBe('#/calendar/2026-12-10')
    expect(hashOnAppOpen('#/calendar/2026-12-10', true, false)).toBe('#/today')
    expect(hashOnAppOpen('#/calendar', true, true)).toBe('#/today')
    const dispatch = readFileSync(new URL('../../supabase/functions/dispatch-alerts/index.ts', import.meta.url), 'utf8')
    expect(dispatch).toContain('planAppointmentReminders')
    expect(dispatch).toContain('event_alert_marks')
    expect(dispatch.indexOf('endedSitterKeys(')).toBeLessThan(dispatch.indexOf('planAppointmentReminders({'))
    const sheet = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    expect(sheet).toContain('Remind everyone')
    expect(sheet).toContain('<BackButton')
  })
})
