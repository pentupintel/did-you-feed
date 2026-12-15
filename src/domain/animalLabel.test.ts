import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { lowFeedTaskTitle } from './lowFeedTask'
import { ANIMAL_CHOICES, animalLabel, type Horse } from './types'

function animal(partial: Partial<Horse>): Horse {
  return partial as Horse
}

describe('animal type labels', () => {
  it('shows Pigs and Chickens and keeps the stored type keys', () => {
    expect(ANIMAL_CHOICES.find((choice) => choice.type === 'pig')).toEqual({ type: 'pig', label: 'Pigs' })
    expect(ANIMAL_CHOICES.find((choice) => choice.type === 'chicken')).toEqual({ type: 'chicken', label: 'Chickens' })
    expect(animalLabel(animal({ type: 'pig' }))).toBe('Pigs')
    expect(animalLabel(animal({ type: 'chicken' }))).toBe('Chickens')
    expect(animalLabel(animal({ type: 'chicken', flockCount: 12 }))).toBe('Chickens · 12')
    expect(lowFeedTaskTitle('pig')).toBe('Low on pig feed')
    expect(lowFeedTaskTitle('chicken')).toBe('Low on chicken feed')
    const ui = [
      readFileSync(new URL('../screens/Horses.tsx', import.meta.url), 'utf8'),
      readFileSync(new URL('../screens/Onboarding.tsx', import.meta.url), 'utf8'),
      readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8'),
    ].join('\n')
    expect(ui).not.toContain('Chicken flock')
    expect(ui).not.toContain('>Pig<')
    const tasks = readFileSync(new URL('./lowFeedTask.ts', import.meta.url), 'utf8')
    expect(tasks).toContain('Low on pig feed')
    expect(tasks).toContain('Low on chicken feed')
  })
})