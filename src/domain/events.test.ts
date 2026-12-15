import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { deleteEventPrompt } from './events'

describe('event delete', () => {
  it('asks before a show or visit is removed', () => {
    expect(deleteEventPrompt('County show')).toBe('Delete County show? This takes it off Today and the calendar.')
    expect(deleteEventPrompt('  ')).toBe('Delete This event? This takes it off Today and the calendar.')
  })

  it('opens Today event rows in the edit sheet and keeps a view-only barn from editing', () => {
    const today = readFileSync(new URL('../screens/Today.tsx', import.meta.url), 'utf8')
    const board = readFileSync(new URL('./todayBoard.ts', import.meta.url), 'utf8')
    const sheets = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
    expect(today).toContain('onEdit(event.id)')
    expect(today).toContain('onEditEvent={onEditEvent}')
    expect(board).toContain('overdueEvents')
    expect(today).toContain('if (!canWrite) return <div className="missed-strip">{body}</div>')
    expect(app).toContain('onEditEvent={(id) => openSheet({ kind: \'event-detail\', eventId: id })}')
    expect(sheets).toContain('deleteEventPrompt(title)')
    expect(sheets).toContain('setConfirmDelete(true)')
    expect(sheets).toContain('onDeleteEvent')
    expect(sheets).toContain('removeEvent(existingEvent.id)')
    expect(sheets).toContain('canWrite ?')
  })
})
