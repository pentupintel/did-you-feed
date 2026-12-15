import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { JournalNote, OutboxEntry } from './types'
import {
  NOTES_NOT_READY,
  canAddJournalNote,
  canDeleteJournalNote,
  canEditJournalNote,
  horsesWithNotes,
  notesForDay,
  notesForHorse,
  planJournalAdd,
  planJournalEdit,
  planJournalRemove,
  sitterNoteFailure,
} from './journalNotes'
import { carePullDecision, confirmChanges } from '../data/syncPlan'

const now = '2026-12-10T15:00:00.000Z'
const later = '2026-12-10T16:00:00.000Z'

function note(partial: Partial<JournalNote> = {}): JournalNote {
  return {
    id: 'n1',
    horseId: null,
    noteDate: '2026-12-10',
    body: 'Window fell out of the barn',
    authorId: 'helper-1',
    authorName: 'Jordan',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncStatus: 'local',
    deviceId: 'phone',
    ...partial,
  }
}

describe('saved notes', () => {
  it('adds a day note and a horse note, and lists each in its own place', () => {
    const day = planJournalAdd({
      id: 'day',
      horseId: null,
      noteDate: '2026-12-10',
      body: 'Window fell out of the barn',
      authorId: 'helper-1',
      authorName: 'Jordan',
      deviceId: 'phone',
      now,
      canWrite: true,
    })
    const horse = planJournalAdd({
      id: 'horse',
      horseId: 'copper',
      noteDate: '2026-12-09',
      body: 'Left the halter on',
      authorId: 'owner-1',
      authorName: 'Caroline',
      deviceId: 'phone',
      now: later,
      canWrite: true,
    })
    if ('error' in day || 'error' in horse) throw new Error('note')
    const rows = [day.row, horse.row]
    expect(notesForDay(rows, '2026-12-10').map((row) => row.id)).toEqual(['day'])
    expect(notesForHorse(rows, 'copper').map((row) => row.body)).toEqual(['Left the halter on'])
    expect(notesForDay(rows, '2026-12-09')).toEqual([])
    expect(notesForHorse(rows, 'maple')).toEqual([])
    const older = note({ id: 'older', createdAt: '2026-12-10T10:00:00.000Z' })
    expect(notesForDay([older, day.row], '2026-12-10').map((row) => row.id)).toEqual(['day', 'older'])
  })

  it('lets the author edit and lets an owner remove someone else’s note', () => {
    const existing = note()
    const edited = planJournalEdit({ existing, body: 'Window is boarded', userId: 'helper-1', now: later })
    if ('error' in edited) throw new Error(edited.error)
    expect(edited.row.id).toBe('n1')
    expect(edited.row.body).toBe('Window is boarded')
    expect(edited.row.authorId).toBe('helper-1')
    expect(planJournalEdit({ existing, body: 'Nope', userId: 'owner-1', now: later })).toEqual({
      error: 'You can only change your own note.',
    })
    const removed = planJournalRemove({ existing, userId: 'owner-1', role: 'owner', now: later })
    if ('error' in removed) throw new Error(removed.error)
    expect(removed.row.id).toBe('n1')
    expect(removed.row.deletedAt).toBe(later)
    expect(notesForDay([removed.row], '2026-12-10')).toEqual([])
    expect(planJournalRemove({ existing, userId: 'helper-1', role: 'helper', now: later })).toEqual({
      error: 'Only the owner can remove a note.',
    })
    expect(planJournalRemove({ existing, userId: 'sitter-1', role: 'sitter', now: later })).toEqual({
      error: 'Only the owner can remove a note.',
    })
    const co = planJournalRemove({ existing, userId: 'co', role: 'helper', coOwner: true, now: later })
    if ('error' in co) throw new Error(co.error)
    expect(co.row.deletedAt).toBe(later)
    expect(canDeleteJournalNote({ role: 'helper', coOwner: true })).toBe(true)
    expect(canDeleteJournalNote({ role: 'helper' })).toBe(false)
    expect(canDeleteJournalNote({ role: 'sitter' })).toBe(false)
    expect(canEditJournalNote({ authorId: 'helper-1', userId: 'co' })).toBe(false)
    expect(canAddJournalNote(true)).toBe(true)
    expect(canAddJournalNote(false)).toBe(false)
    expect(planJournalAdd({
      horseId: null,
      noteDate: '2026-12-10',
      body: 'Hi',
      authorId: 'sitter-1',
      authorName: 'Sam',
      deviceId: 'phone',
      now,
      canWrite: true,
    })).toHaveProperty('row.authorId', 'sitter-1')
  })

  it('uploads a note and keeps a newer local copy when the server is older', async () => {
    const row = note({ body: 'Boarded', updatedAt: later })
    const queued: OutboxEntry = {
      id: 'note-1',
      entity: 'journalNotes',
      entityId: row.id,
      op: 'upsert',
      payload: row,
      createdAt: later,
    }
    const dropped = await confirmChanges([queued], async () => {
      throw new Error('offline')
    })
    expect(dropped.confirmed).toEqual([])
    const server = new Map<string, JournalNote>()
    const sent = await confirmChanges([queued], async (entry) => {
      server.set(entry.entityId, entry.payload as JournalNote)
    })
    expect(sent.confirmed).toEqual(['note-1'])
    expect(server.get('n1')?.body).toBe('Boarded')
    expect(carePullDecision({ localUpdatedAt: later, remoteUpdatedAt: now, pending: true })).toBe('keep')
  })

  it('refuses a blank note and leaves the migration additive', () => {
    expect(planJournalAdd({
      horseId: null,
      noteDate: '2026-12-10',
      body: '   ',
      authorId: 'helper-1',
      authorName: 'Jordan',
      deviceId: 'phone',
      now,
      canWrite: true,
    })).toEqual({ error: 'Write the note before saving.' })
    const sql = readFileSync(new URL('../../supabase/migrations/20261210210000_journal_notes.sql', import.meta.url), 'utf8')
    expect(sql).toContain('create table if not exists public.journal_notes')
    expect(sql).toContain('revoke delete on table public.journal_notes from authenticated')
    expect(sql).toContain('public.is_member(barn_id)')
    expect(sql).toContain('deleted_at')
    expect(sql).toContain('Only the owner can remove a note')
    expect(sql).toContain('sitter_add_journal_note')
    expect(sql).toContain('sitter_journal_notes')
    expect(sql.toLowerCase()).not.toMatch(/^\s*update\s+public\./m)
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    expect(remote).toContain("throw new SyncSkip('Saved notes are not in the barn yet.')")
    const view = readFileSync(new URL('../screens/SitterView.tsx', import.meta.url), 'utf8')
    const chores = view.indexOf('<SitterTask')
    const journal = view.indexOf('<SitterJournal')
    expect(chores).toBeGreaterThan(-1)
    expect(journal).toBeGreaterThan(chores)
    expect(view).toContain('horsesWithNotes')
    expect(view).toContain('<button type="button" className="clay journal-open"')
    expect(view).toContain('<Sheet title={title}')
    const editor = readFileSync(new URL('../ui/JournalNotes.tsx', import.meta.url), 'utf8')
    const form = editor.slice(editor.indexOf('function NoteForm'))
    expect(form).not.toContain('<BackButton')
    const remove = editor.slice(editor.indexOf("removing ? ("), editor.indexOf('notes.length === 0'))
    expect(remove).not.toContain('<BackButton')
    expect(sitterNoteFailure(true)).toEqual({ keepDraft: true, message: NOTES_NOT_READY })
    expect(horsesWithNotes([{ id: 'copper' }, { id: 'maple' }], [note({ id: 'h', horseId: 'copper' })]).map((row) => row.id)).toEqual(['copper'])
  })

  it('hides the empty Notes box and keeps only Add a note until a note exists', () => {
    const editor = readFileSync(new URL('../ui/JournalNotes.tsx', import.meta.url), 'utf8')
    const box = editor.indexOf('<button type="button" className="clay journal-open"')
    const guard = editor.lastIndexOf('{notes.length === 0 ? null : (', box)
    expect(guard).toBeGreaterThan(-1)
    expect(editor.indexOf('</button>', box)).toBeLessThan(editor.indexOf('      )}', editor.indexOf('</button>', box)) + 10)
    expect(editor.slice(box, editor.indexOf('Add a note', box))).toContain(')}')
    expect(editor).toContain('Add a note')
    const view = readFileSync(new URL('../screens/SitterView.tsx', import.meta.url), 'utf8')
    const sitterBox = view.indexOf('<button type="button" className="clay journal-open"')
    expect(view.lastIndexOf('{notes.length === 0 ? null : (', sitterBox)).toBeGreaterThan(-1)
    const today = readFileSync(new URL('../screens/Today.tsx', import.meta.url), 'utf8')
    expect(today).toContain('<JournalNotes date={today} />')
  })
})
