import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Horse, MealItem, FeedLine } from './types'
import { feedDisplayText, feedTagPrefix, itemsForFeeding, mealEditsToSave, mealSlotLabel, parseFeedLineText, formatFeedLineText, withFeedTag } from './feedMenu'
import { checkoffFeedLines } from './animalFeeding'

const meal = (patch: Partial<MealItem>): MealItem => ({
  id: 'm1', horseId: 'copper', taskId: 'noon', lineId: 'l1', name: '[feed] Senior · 1 scoop', amount: '', unit: '', prep: '',
  createdAt: 'a', updatedAt: 'a', deletedAt: null, syncStatus: 'synced', deviceId: 'phone', ...patch,
})

describe('feed kind tags are not shown', () => {
  it('strips each stored tag for display and leaves the stored text alone', () => {
    for (const tag of ['feed', 'hay', 'supplement', 'medication', 'FEED']) {
      expect(feedDisplayText('[' + tag + '] Senior · 1 scoop')).toBe('Senior · 1 scoop')
    }
    expect(feedDisplayText('[supplement] 1 cup of aloe')).toBe('1 cup of aloe')
    expect(feedDisplayText('Timothy hay · 2 flakes')).toBe('Timothy hay · 2 flakes')
    expect(feedDisplayText('Hay [feed] mix')).toBe('Hay [feed] mix')
    expect(feedDisplayText(null)).toBe('')
    const stored = '[feed] Senior · 1 scoop'
    feedDisplayText(stored)
    expect(stored).toBe('[feed] Senior · 1 scoop')
  })

  it('shows a meal row without its tag', () => {
    expect(mealSlotLabel(meal({ amount: '2', unit: 'scoops', prep: 'soaked' }))).toBe('Senior · 1 scoop · 2 scoops · soaked')
    expect(mealSlotLabel(meal({ name: 'Beet pulp', amount: '1', unit: 'cup' }))).toBe('Beet pulp · 1 cup')
  })

  it('keeps the tag when a name is edited over the shown words', () => {
    expect(feedTagPrefix('[hay] Timothy')).toBe('[hay] ')
    expect(feedTagPrefix('Timothy')).toBe('')
    expect(withFeedTag('[feed] Senior · 1 scoop', 'Senior mash')).toBe('[feed] Senior mash')
    expect(withFeedTag('Beet pulp', 'Beet pulp soaked')).toBe('Beet pulp soaked')
    expect(withFeedTag('[feed] Senior', '')).toBe('')
    expect(withFeedTag('[feed] Senior', '[hay] Grass')).toBe('[hay] Grass')
    const loaded = [meal({})]
    const edited = [meal({ name: withFeedTag(loaded[0].name, 'Senior mash') })]
    expect(mealEditsToSave(loaded, edited)[0]?.name).toBe('[feed] Senior mash')
    // Opening and saving without typing writes nothing, so stored text is untouched.
    expect(mealEditsToSave(loaded, [meal({ name: withFeedTag(loaded[0].name, feedDisplayText(loaded[0].name)) })])).toEqual([])
  })

  it('keeps the kind on a feed line through parse and format', () => {
    const parsed = parseFeedLineText('[supplement] Joint powder · 1 scoop')
    expect(parsed).toEqual({ name: 'Joint powder', amount: '1 scoop', kind: 'supplement' })
    expect(formatFeedLineText(parsed)).toBe('[supplement] Joint powder · 1 scoop')
  })

  it('check-off and Today lists show no tags for lines or meal rows', () => {
    const animal = { id: 'copper', name: 'Copper', feedByTime: false } as unknown as Horse
    const line = { id: 'l1', horseId: 'copper', position: 0, text: '[feed] Senior · 1 scoop', photos: [], createdAt: 'a', updatedAt: 'a', deletedAt: null, syncStatus: 'synced', deviceId: 'p' } as unknown as FeedLine
    const lines = checkoffFeedLines({ animal, taskId: 'noon', feedings: [], lines: [line], meals: [meal({})] })
    expect(lines.join(' | ')).not.toMatch(/\[(feed|hay|supplement|medication)\]/i)
    expect(itemsForFeeding({ animal, taskId: 'noon', lines: [line], feedings: [], meals: [meal({})] }).every((item) => !item.name.includes('['))).toBe(true)
  })

  it('no screen prints a raw feed line or meal name', () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
    expect(read('../ui/CareCard.tsx')).toContain('feedDisplayText(line.text)')
    expect(read('../ui/CareCard.tsx')).not.toMatch(/>\{line\.text\}</)
    const setup = read('../screens/BarnSetup.tsx')
    expect(setup).toContain('feedDisplayText(line.text)')
    expect(setup).not.toMatch(/>\s*\{line\.text\}\s*</)
    expect(setup).not.toMatch(/for \$\{line\.text\}/)
    const menu = read('../ui/FeedMenu.tsx')
    expect(menu).toContain('value={feedDisplayText(meal.name)}')
    expect(menu).toContain('withFeedTag(meal.name')
  })
})
