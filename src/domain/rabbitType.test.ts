import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { ANIMAL_CHOICES, animalColor, animalLabel, type Horse } from './types'
import { isRideHorse } from './rides'

describe('rabbit animal type', () => {
  it('is offered in the Kind picker, just before Other', () => {
    const types = ANIMAL_CHOICES.map((choice) => choice.type)
    expect(ANIMAL_CHOICES.find((choice) => choice.type === 'rabbit')).toEqual({ type: 'rabbit', label: 'Rabbits' })
    expect(types.indexOf('rabbit')).toBe(types.indexOf('other') - 1)
  })

  it('is labeled Rabbit on the profile', () => {
    expect(animalLabel({ type: 'rabbit' } as Horse)).toBe('Rabbit')
    expect(animalColor('rabbit')).toBe('white')
  })

  it('cannot be ridden, like the other non-horse kinds', () => {
    expect(isRideHorse({ type: 'rabbit' })).toBe(false)
  })

  it('survives a sync from the server instead of falling back to horse', () => {
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    expect(remote).toContain("row.type === 'rabbit'")
  })
})
