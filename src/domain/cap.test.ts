import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { animalsKept } from './types'

describe('there is no animal cap', () => {
  it('keeps the 21st animal and the 50th animal', () => {
    const fifty = Array.from({ length: 50 }, (_, index) => ({ id: `animal-${index + 1}` }))
    expect(animalsKept(fifty.slice(0, 21))).toHaveLength(21)
    expect(animalsKept(fifty)).toHaveLength(50)
    expect(animalsKept(fifty)[20]?.id).toBe('animal-21')
    expect(animalsKept(fifty)[49]?.id).toBe('animal-50')
    const db = readFileSync(new URL('../data/db.ts', import.meta.url), 'utf8')
    expect(db).toContain('animalsKept(horses)')
    expect(db).not.toContain('ANIMAL_CAP')
    expect(db).not.toContain('animalCapMessage')
    const horses = readFileSync(new URL('../screens/Horses.tsx', import.meta.url), 'utf8')
    const onboarding = readFileSync(new URL('../screens/Onboarding.tsx', import.meta.url), 'utf8')
    expect(horses).toContain('animalCountLabel(live.length)')
    expect(horses).not.toContain('holds')
    expect(horses).not.toContain('Hide one to add another')
    expect(onboarding).not.toContain('20 animals')
    expect(onboarding).not.toContain('Hide one to add another')
    const sql = readFileSync(new URL('../../supabase/migrations/20261208160000_drop_animal_cap.sql', import.meta.url), 'utf8')
    expect(sql).toContain('drop trigger if exists animals_cap on public.animals')
    expect(sql).toContain('drop function if exists public.enforce_animal_cap()')
    expect(sql).toContain('drop function if exists public.animal_cap()')
  })
})
