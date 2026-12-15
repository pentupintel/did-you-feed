import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { taskStartDate } from './addTask'
import { hashOnAppOpen } from './gate'

describe('calendar add task', () => {
  it('prefills the selected day, and today when nothing is selected', () => {
    expect(taskStartDate(null, '2026-12-07')).toBe('2026-12-07')
    expect(taskStartDate(undefined, '2026-12-07')).toBe('2026-12-07')
    expect(taskStartDate('2026-12-20', '2026-12-07')).toBe('2026-12-20')
    expect(taskStartDate('tomorrow', '2026-12-07')).toBe('2026-12-07')
  })

  it('puts Today’s round add button on the calendar and keeps the chosen day', () => {
    const calendar = readFileSync(new URL('../screens/CalendarScreen.tsx', import.meta.url), 'utf8')
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
    const sheet = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    const add = sheet.slice(sheet.indexOf('export function AddSheet'))
    expect(calendar).toContain('aria-label="Add a task"')
    expect(calendar).toContain('className="today-add"')
    expect(calendar).not.toContain('today-add is-floating')
    expect(calendar).toContain('onClick={onAdd}')
    expect(calendar).toContain('{canWrite ? (')
    const button = calendar.slice(calendar.indexOf('aria-label="Add a task"') - 160, calendar.indexOf('aria-label="Add a task"'))
    expect(button).toContain('canWrite')
    expect(button).not.toContain('canManageBarn')
    expect(app).toContain('onAdd={() => openSheet({ kind: \'add\', seed: { date: taskStartDate(calendarDay, localDate()) } })}')
    expect(app).toContain("onAdd={() => openSheet({ kind: 'add', seed: {} })}")
    expect(app).toContain('setCalendarDay(date)')
    expect(add).toContain('taskStartDate(')
    expect(add).toContain('[openedOn]')
    expect(add).toContain('<Sheet')
    expect(css).toContain('.today-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }')
    expect(css).toContain('.today-heading-copy { min-width: 0; }')
    expect(css).toContain('flex: none;')
    expect(hashOnAppOpen('#/calendar', true)).toBe('#/today')
  })
})
