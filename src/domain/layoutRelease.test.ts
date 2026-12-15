import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CARE_CARD_ORDER, dailyFeedingError, gearSaveError, notesBlocks, stallField } from './careCard'
import { amountForThisFeed } from './feedMenu'
import { hashOnAppOpen } from './gate'
import { canCancelBilling, canEditAnimalCare } from './memberAccess'
import { accessChangeError, portionForLine, portionLabel } from './mealPlan'

function outsideRoutines(sql: string): string {
  let outside = true
  let text = ''
  for (let i = 0; i < sql.length; i += 1) {
    if (sql.startsWith('$$', i)) {
      outside = !outside
      i += 1
      continue
    }
    if (outside) text += sql[i]
  }
  return text
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
}

describe('release 2 layout', () => {
  it('keeps the care card in the agreed order and leaves old notes alone', () => {
    expect(CARE_CARD_ORDER).toEqual([
      'photo',
      'notes',
      'feeding',
      'savedFeeds',
      'stall',
      'turnout',
      'gear',
      'history',
      'otherPhotos',
    ])
    const notes = 'Stall: box 4\nHalter on the door\nOne per line'
    expect(notesBlocks({ sitterNotes: notes, notes: 'Other' }).map((block) => block.text)).toEqual([notes, 'Other'])
    expect(stallField({ stall: null })).toBe('')
    expect(stallField({ stall: null })).not.toContain('Halter')
    expect(stallField({ stall: 'Box 4' })).toBe('Box 4')
  })

  it('does not give carrots the hay amount', () => {
    const hay = { id: 'hay', name: 'Hay', amount: '2 flakes' }
    const carrots = { id: 'carrots', name: 'Carrots', amount: '2 flakes of hay' }
    expect(amountForThisFeed(carrots, { lineId: 'carrots', amount: '' }, [hay, carrots])).toBe('')
    expect(amountForThisFeed(carrots, { lineId: 'carrots', amount: 'a handful' }, [hay, carrots])).toBe('a handful')
    expect(amountForThisFeed(hay, { lineId: 'hay', amount: '' }, [hay, carrots])).toBe('2 flakes')
    const portion = portionForLine({ lineId: 'carrots', name: 'Carrots', amount: 'a handful', unit: '', prep: 'soaked' })
    expect(portionLabel(portion)).toBe('Carrots · a handful · soaked')
    expect(portion.amount).not.toContain('flakes')
  })

  it('refuses an empty feeding or an unnamed sheet', () => {
    expect(dailyFeedingError({ name: '', time: '12:00', animalIds: ['a'] })).toBe('Name this feeding.')
    expect(dailyFeedingError({ name: 'Lunch', time: '', animalIds: ['a'] })).toBe('Set a time.')
    expect(dailyFeedingError({ name: 'Lunch', time: '12:00', animalIds: [] })).toBe('Choose who eats at this time.')
    expect(gearSaveError('')).toBe('Name the sheet or blanket before saving.')
    expect(gearSaveError('Navy')).toBeNull()
  })

  it('lets a co-owner edit care and keeps billing with the owner', () => {
    expect(canEditAnimalCare('helper', true)).toBe(true)
    expect(canCancelBilling('helper', true)).toBe(false)
    expect(canCancelBilling('owner', false)).toBe(true)
    expect(canCancelBilling('owner', true)).toBe(false)
    expect(accessChangeError({ isPrimaryOwner: true, role: 'helper', endsOn: '' })).toMatch(/owner/)
    expect(accessChangeError({ isPrimaryOwner: false, role: 'sitter', endsOn: 'soon' })).toMatch(/end date/)
  })

  it('adds nullable columns and does not rewrite existing rows', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261210180000_care_layout.sql', import.meta.url), 'utf8')
    const body = outsideRoutines(sql)
      .split('\n')
      .filter((line) => !/^\s*grant\b/i.test(line))
      .join('\n')
    expect(body.toLowerCase()).not.toMatch(/^\s*update\b/m)
    expect(body.toLowerCase()).not.toMatch(/^\s*delete\b/m)
    expect(body.toLowerCase()).not.toMatch(/^\s*drop\b/m)
    const adds = body.split('\n').filter((line) => /add column/i.test(line))
    expect(adds.length).toBeGreaterThan(0)
    for (const line of adds) expect(line.toLowerCase()).not.toContain('default')
    expect(sql).toContain('co_owner')
    expect(sql).toContain('meal_items')
    expect(sql).toContain('animal_gear')
    expect(hashOnAppOpen('#/setup', true)).toBe('#/today')
  })
})
