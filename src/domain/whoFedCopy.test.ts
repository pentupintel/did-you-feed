import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { whoFedMessage, whoFedPrefix } from './whoFedCopy'

describe('late chore wording', () => {
  it('matches the chore name and keeps feeding chores on WHO FED??', () => {
    expect(whoFedPrefix('  Morning Feed ')).toBe('WHO FED??')
    expect(whoFedPrefix('Evening feed')).toBe('WHO FED??')
    expect(whoFedPrefix('Horses turn out')).toBe('WHO TURNED THE HORSES OUT?')
    expect(whoFedPrefix('Horses brought in to stalls')).toBe('WHO BROUGHT THE HORSES IN?')
    expect(whoFedPrefix('Water troughs')).toBe('WHO FILLED THE WATER TROUGHS?')
    expect(whoFedPrefix('Water trough')).toBe('WHO FILLED THE WATER TROUGHS?')
    expect(whoFedPrefix('Clean water troughs')).toBe('WHO CLEANED THE WATER TROUGHS?')
    expect(whoFedPrefix('Water bucket')).toBe('WHO FILLED THE WATER BUCKETS?')
    expect(whoFedPrefix('Water buckets')).toBe('WHO FILLED THE WATER BUCKETS?')
    expect(whoFedPrefix('Clean stalls')).toBe('WHO CLEANED THE STALLS?')
    expect(whoFedPrefix('Chore-clean stalls')).toBe('WHO CLEANED THE STALLS?')
    expect(whoFedPrefix('Low on horse feed')).toBe('WHO GOT FEED?')
    expect(whoFedPrefix('Low on pig feed')).toBe('WHO GOT FEED?')
    expect(whoFedPrefix('Low on chicken feed')).toBe('WHO GOT FEED?')
    expect(whoFedPrefix('Blankets', 'care')).toBe('WHO BLANKETED?')
    expect(whoFedPrefix('Blanket', 'care')).toBe('WHO BLANKETED?')
    expect(whoFedPrefix('Something else', 'blankets')).toBe('WHO BLANKETED?')
    expect(whoFedPrefix('Feed the chickens', 'feeding')).toBe('WHO FED??')
    expect(whoFedPrefix('Fly spray', 'extra')).toBe('WHO DID THIS?')
    expect(whoFedPrefix('Medication- Bute', 'med')).toBe('WHO DID THIS?')
    expect(whoFedPrefix('Hay', 'hay')).toBe('WHO GAVE HAY?')
    expect(whoFedPrefix('Evening hay', 'hay')).toBe('WHO GAVE HAY?')
    expect(whoFedMessage({ title: 'Hay', kind: 'hay', when: 'today at 7:00 AM', reminder: 1 })).toBe(
      'WHO GAVE HAY? Hay was due today at 7:00 AM and is still open.',
    )
    const sheet = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    const types = sheet.slice(sheet.indexOf('const CHORE_TYPES'), sheet.indexOf('const APPOINTMENT_TYPES'))
    expect(types.indexOf("label: 'Feeding'")).toBeLessThan(types.indexOf("label: 'Hay'"))
    expect(types.indexOf("label: 'Hay'")).toBeLessThan(types.indexOf("label: 'Blanket'"))
    expect(sheet).toContain('<HayMark />')
    const tasksSql = readFileSync(new URL('../../supabase/migrations/20261202180000_round2.sql', import.meta.url), 'utf8')
    const tasks = tasksSql.slice(tasksSql.indexOf('create table if not exists public.tasks'), tasksSql.indexOf('create table if not exists public.events'))
    expect(tasks).toContain('kind text not null')
    expect(tasks).not.toContain('check (kind')
  })

  it('swaps only the prefix and keeps both message shapes', () => {
    expect(
      whoFedMessage({ title: 'Water troughs', kind: 'care', when: 'today at 8:00 AM', reminder: 1 }),
    ).toBe('WHO FILLED THE WATER TROUGHS? Water troughs was due today at 8:00 AM and is still open.')
    expect(
      whoFedMessage({ title: 'Blankets', kind: 'care', when: 'today at 5:15 PM', reminder: 2 }),
    ).toBe('WHO BLANKETED? Still not marked. Blankets. Due today at 5:15 PM.')
  })

  it('offers Blankets as a Care chore at 5:15 PM and leaves Extra in the data model', () => {
    const sheet = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    const types = readFileSync(new URL('./types.ts', import.meta.url), 'utf8')
    const schedule = readFileSync(new URL('./schedule.ts', import.meta.url), 'utf8')
    expect(sheet).toContain("label: 'Blanket'")
    expect(sheet).not.toContain("label: 'Care'")
    expect(sheet).toContain("setTitle('Blanket')")
    expect(sheet).toContain("setKind('care')")
    expect(sheet).toContain("setTime('17:15')")
    expect(sheet).not.toContain("label: 'Extra'")
    expect(types).toContain("'extra'")
    expect(schedule).toContain("task.kind === 'extra'")
  })
})