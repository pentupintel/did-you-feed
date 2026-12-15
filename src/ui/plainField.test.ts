import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { plainTextField } from './plainField'

describe('task title is not a contact field', () => {
  it('does not use a name token that phones autofill', () => {
    expect(plainTextField.autoComplete).toBe('off')
    expect(plainTextField.autoCapitalize).toBe('sentences')
    expect(plainTextField.autoCorrect).toBe('on')
    expect(plainTextField['data-1p-ignore']).toBe('true')
    expect(plainTextField['data-lpignore']).toBe('true')
    expect(plainTextField['data-form-type']).toBe('other')
    expect(JSON.stringify(plainTextField).toLowerCase()).not.toContain('name')
  })

  it('labels the add and edit chore field Name, and keeps the input off contact autofill', () => {
    const src = readFileSync(new URL('./sheets.tsx', import.meta.url), 'utf8')
    const field = src.slice(src.indexOf('<span>Name</span>'), src.indexOf('Animals</h3>'))
    expect(field).toContain('What needs doing?')
    expect(field).toContain('{...plainTextField}')
    const tokens = [...field.matchAll(/\b(?:name|id)="([^"]+)"/g)].map((match) => match[1])
    expect(tokens).toEqual(['task-title', 'task-title'])
    for (const token of tokens) expect(token.toLowerCase()).not.toContain('name')
    expect(src).not.toContain('<span>Task</span>')
    expect(src).toContain("const ONE_TIME_CHORE = 'One-time chore'")
    expect(src).toContain("const APPOINTMENT_TYPES: EventType[] = ['vet', 'farrier', 'dentist', 'show', 'other']")
    expect(src).toContain('chooseOneTimeChore')
    expect(src).toContain("title.trim() || (oneTimeChore ? ONE_TIME_CHORE : '')")
    const chore = src.slice(src.indexOf('block-label">Chore'), src.indexOf('block-label">Appointment'))
    expect(chore).toContain('{ONE_TIME_CHORE}')
    expect(chore).not.toContain('Chore / task')
    const appointment = src.slice(src.indexOf('block-label">Appointment'), src.indexOf('<span>Name</span>'))
    expect(appointment).not.toContain('ONE_TIME_CHORE')
    expect(appointment).not.toContain("'chore'")
    const setup = readFileSync(new URL('../screens/BarnSetup.tsx', import.meta.url), 'utf8')
    expect(setup).not.toContain('aria-label="Feeding name"')
    expect(setup).not.toContain('placeholder="Name"')
    expect(setup).toContain('Feeding schedule')
  })

  it('leaves animal labels and turns their autofill off', () => {
    const horses = readFileSync(new URL('../screens/Horses.tsx', import.meta.url), 'utf8')
    const setup = readFileSync(new URL('../screens/Onboarding.tsx', import.meta.url), 'utf8')
    expect(horses).toContain("kind === 'chicken' ? 'Flock name' : 'Name'")
    expect(horses).toContain('autoComplete="off" value={name}')
    expect(setup).toContain("kind === 'chicken' ? 'Flock name' : 'Name'")
    expect(setup).toContain('autoComplete="off"\n              value={draft}')
    expect(setup).toContain('autoComplete="off" value={animalName}')
  })
})
