import { describe, expect, it } from 'vitest'
import { compareTimes, formatTime, minutesOfDay } from './dates'
import { buildDemo } from './demo'
import { choresOnDate } from './schedule'

describe('time of day', () => {
  it('orders morning before evening even when the clock text would not', () => {
    expect(minutesOfDay('9:00')).toBeLessThan(minutesOfDay('19:00'))
    expect(minutesOfDay('09:00')).toBe(9 * 60)
    expect(minutesOfDay('7:00 PM')).toBe(19 * 60)
    expect(formatTime('19:00')).toBe('7:00 PM')
    expect(formatTime('9:00')).toBe('9:00 AM')
    const shown = ['7:00 PM', '9:00 AM']
    const byClockText = [...shown].sort((a, b) => a.localeCompare(b))
    const byDay = ['19:00', '9:00'].sort(compareTimes).map(formatTime)
    expect(byClockText).toEqual(['7:00 PM', '9:00 AM'])
    expect(byDay).toEqual(['9:00 AM', '7:00 PM'])
  })

  it('lists a calendar day from morning feed to evening feed', () => {
    const snap = buildDemo(new Date(2026, 11, 2, 12, 0, 0), 'device')
    const titles = choresOnDate(snap, '2026-12-05').map((task) => task.title)
    const morning = titles.indexOf('Morning feed')
    const evening = titles.indexOf('Evening feed')
    expect(morning).toBeGreaterThanOrEqual(0)
    expect(evening).toBeGreaterThan(morning)
    const times = choresOnDate(snap, '2026-12-05').map((task) => minutesOfDay(task.time))
    expect(times).toEqual([...times].sort((a, b) => a - b))
  })
})
