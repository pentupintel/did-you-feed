import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { setupStepLabel } from './install'
import { explicitBarnName, explicitDisplayName, ownerSetupResume } from './ownerSetup'

describe('unfinished owner setup', () => {
  it('opens the name step empty after the recovery code, on the next device', () => {
    const stopped = ownerSetupResume({
      offerInstall: false,
      ownerName: 'caroline',
      username: 'caroline',
      barnName: '',
    })
    expect(stopped).toEqual({ step: 1, name: '' })
    expect(explicitDisplayName('Caroline', 'caroline')).toBe('')
    expect(explicitDisplayName('Owner', 'caroline')).toBe('')
    expect(setupStepLabel(1, false)).toBe(setupStepLabel(1, true))
    expect(setupStepLabel(1, false)).toBe('2 of 6')
  })

  it('keeps a name she typed and moves on to the barn', () => {
    expect(explicitDisplayName('Caroline Pent', 'caroline')).toBe('Caroline Pent')
    expect(
      ownerSetupResume({
        offerInstall: false,
        ownerName: 'Caroline Pent',
        username: 'caroline',
        barnName: 'My barn',
      }),
    ).toEqual({ step: 2, name: 'Caroline Pent' })
    expect(explicitBarnName('Manor Woods')).toBe('Manor Woods')
    expect(
      ownerSetupResume({
        offerInstall: false,
        ownerName: 'Caroline Pent',
        username: 'caroline',
        barnName: 'Manor Woods',
      }).step,
    ).toBe(3)
  })

  it('still offers the home-screen step in the browser before the name', () => {
    expect(
      ownerSetupResume({ offerInstall: true, ownerName: 'caroline', username: 'caroline' }),
    ).toEqual({ step: 0, name: '' })
    expect(setupStepLabel(2, true)).toBe('3 of 6')
    expect(setupStepLabel(2, false)).toBe('3 of 6')
  })

  it('does not save or prefill the username as the display name', () => {
    const onboarding = readFileSync(new URL('../screens/Onboarding.tsx', import.meta.url), 'utf8')
    const remote = readFileSync(new URL('../data/remote.ts', import.meta.url), 'utf8')
    expect(onboarding).toContain('ownerSetupResume')
    expect(onboarding).not.toContain('settings.ownerName ? 2')
    const setup = remote.slice(remote.indexOf("choice.kind === 'create' && !create"), remote.indexOf("choice.kind === 'removed'"))
    expect(setup).toContain('explicitDisplayName')
    expect(setup).toContain('ownerName: typedName')
  })
})
