import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { SITTER_DAYS_DEFAULT, SITTER_NAME_PLACEHOLDER, sitterFormAfterCreate, sitterRowRemoval } from './sitterForm'

describe('sitter link form', () => {
  it('starts empty and resets after a link is created', () => {
    expect(SITTER_NAME_PLACEHOLDER).not.toMatch(/sam ortiz/i)
    expect(sitterFormAfterCreate()).toEqual({ name: '', days: SITTER_DAYS_DEFAULT, endDate: '' })
    const access = readFileSync(new URL('../screens/Access.tsx', import.meta.url), 'utf8')
    const form = readFileSync(new URL('../screens/AddLogin.tsx', import.meta.url), 'utf8')
    expect(access).not.toContain('Sam Ortiz')
    expect(access).not.toContain('Create sitter link')
    expect(form).toContain('Sitter')
    expect(form).toContain('<BackButton')
    expect(form).toContain('kind')
  })

  it('names the link that was removed, not the newest one', () => {
    const rows = [
      { id: 'sue', name: 'Sue Dean' },
      { id: 'susan', name: 'Susan Dean' },
    ]
    expect(rows.map(sitterRowRemoval)).toEqual([
      { id: 'sue', message: 'Sue Dean is off the list.' },
      { id: 'susan', message: 'Susan Dean is off the list.' },
    ])
    const access = readFileSync(new URL('../screens/Access.tsx', import.meta.url), 'utf8')
    const list = access.slice(access.indexOf('openLinks.map'), access.indexOf('function SitterLinkCard'))
    const card = access.slice(access.indexOf('function SitterLinkCard'), access.indexOf('export function PushPanel'))
    expect(list).toContain('key={link.id}')
    expect(card).toContain('sitterRowRemoval(link)')
    expect(card).toContain('name={link.name}')
    expect(card).toContain('link.token')
    expect(card).not.toContain('openLinks[0]')
  })
})
