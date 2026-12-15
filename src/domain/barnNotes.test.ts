import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BARN_NOTES_MAX, barnNotesCredit, normalizeBarnNotes } from './barnNotes'

describe('barn notes', () => {
  it('keeps line breaks and stops at 4000 characters', () => {
    expect(normalizeBarnNotes('  Roll the hose.\n\nLights off.  ')).toBe('Roll the hose.\n\nLights off.')
    expect(normalizeBarnNotes('a'.repeat(4005))).toHaveLength(BARN_NOTES_MAX)
    expect(BARN_NOTES_MAX).toBe(4000)
  })

  it('names who edited it', () => {
    const credit = barnNotesCredit('Alex Morgan', '2026-12-05T15:00:00.000Z')
    expect(credit.startsWith('Last edited by Alex Morgan, ')).toBe(true)
    expect(barnNotesCredit('  ', '2026-12-05T15:00:00.000Z')).toContain('Someone')
  })

  it('is a paragraph on the Horses tab, with member read and paused writes blocked', () => {
    const horses = readFileSync(new URL('../screens/Horses.tsx', import.meta.url), 'utf8')
    const ui = readFileSync(new URL('../ui/BarnNotes.tsx', import.meta.url), 'utf8')
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    const sql = readFileSync(new URL('../../supabase/migrations/20261205210000_barn_notes.sql', import.meta.url), 'utf8')
    expect(horses).toContain('<BarnNotes')
    expect(ui).toContain('Show more')
    expect(ui).toContain('Add barn notes')
    expect(css).toContain('white-space: pre-wrap') 
    expect(sql).toContain('force row level security')
    expect(sql).toContain('barn_is_paused')
    expect(sql).toContain('revoke delete on table public.barn_notes from authenticated')
    expect(sql).toContain('is_member')
  })
})