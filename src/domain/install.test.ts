import { describe, expect, it } from 'vitest'
import {
  installPlatform,
  isStandalone,
  installColumns,
  setupStepLabel,
  shouldShowInstallBanner,
  shouldShowInstallStep,
} from './install'

describe('home screen step', () => {
  it('tells iPhone Safari, other iPhone browsers, Android, and desktop apart', () => {
    expect(installPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Version/17.5 Mobile/15E148 Safari/604.1')).toBe('ios-safari')
    expect(installPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1')).toBe('ios-other')
    expect(installPlatform('Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) Version/17.5 Mobile/15E148 Safari/604.1')).toBe('ios-safari')
    expect(installPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126.0.6478.122 Mobile Safari/537.36')).toBe('android')
    expect(installPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36')).toBe('desktop')
  })

  it('skips the step when the app is already installed or the choice is saved', () => {
    expect(isStandalone({ displayMode: 'standalone' })).toBe(true)
    expect(isStandalone({ navigatorStandalone: true })).toBe(true)
    expect(isStandalone({ displayMode: 'browser' })).toBe(false)
    expect(shouldShowInstallStep({ standalone: false, choice: null })).toBe(true)
    expect(shouldShowInstallStep({ standalone: true, choice: null })).toBe(false)
    expect(shouldShowInstallStep({ standalone: false, choice: 'later' })).toBe(false)
    expect(shouldShowInstallStep({ standalone: false, choice: 'added' })).toBe(false)
  })

  it('reminds on Today only after a skip, until the home-screen app is open', () => {
    expect(shouldShowInstallBanner({ standalone: false, choice: 'later' })).toBe(true)
    expect(shouldShowInstallBanner({ standalone: true, choice: 'later' })).toBe(false)
    expect(shouldShowInstallBanner({ standalone: false, choice: 'added' })).toBe(false)
    expect(shouldShowInstallBanner({ standalone: false, choice: null })).toBe(false)
  })

  it('puts this phone first and spells out both home-screen paths', () => {
    const iphone = installColumns('ios-safari')
    expect(iphone.map((column) => column.id)).toEqual(['iphone', 'android'])
    expect(iphone[0]?.highlight).toBe(true)
    expect(iphone[1]?.highlight).toBe(false)
    expect(installColumns('ios-other')[0]?.id).toBe('iphone')
    const android = installColumns('android')
    expect(android.map((column) => column.id)).toEqual(['android', 'iphone'])
    expect(android[0]?.highlight).toBe(true)
    const desktop = installColumns('desktop')
    expect(desktop.map((column) => [column.id, column.highlight])).toEqual([
      ['iphone', false],
      ['android', false],
    ])
    const iphoneText = iphone[0]?.steps.map((step) => `${step.lead}${step.strong ?? ''}${step.mid ?? ''}${step.strong2 ?? ''}${step.tail ?? ''}`)
    expect(iphoneText).toEqual([
      'Open app.didyoufeed.com in Safari',
      'Tap Share',
      'Tap Add to Home Screen',
      'Tap Add',
    ])
    expect(iphone[0]?.steps[1]?.shareIcon).toBe(true)
    const androidText = android[0]?.steps.map((step) => `${step.lead}${step.strong ?? ''}${step.mid ?? ''}${step.strong2 ?? ''}${step.tail ?? ''}`)
    expect(androidText).toEqual([
      'Open app.didyoufeed.com in Chrome',
      'Tap the ⋮ menu',
      'Tap Add to Home screen or Install app',
      'Tap Install',
    ])
  })

  it('uses the same step numbers in the browser and the installed app', () => {
    expect(setupStepLabel(0, true)).toBe('1 of 6')
    expect(setupStepLabel(1, true)).toBe('2 of 6')
    expect(setupStepLabel(1, false)).toBe('2 of 6')
    expect(setupStepLabel(3, true)).toBe('4 of 6')
    expect(setupStepLabel(3, false)).toBe('4 of 6')
    expect(setupStepLabel(5, false)).toBe('6 of 6')
  })
})

import { homePopupLine, shouldShowHomePopup } from './install'
describe('home screen popup', () => {
  it('shows on every browser visit to signed-in phones and never in the installed app', () => {
    const base = { signedIn: true, standalone: false, closed: false }
    expect(shouldShowHomePopup({ ...base, platform: 'ios-safari' })).toBe(true)
    expect(shouldShowHomePopup({ ...base, platform: 'android' })).toBe(true)
    expect(shouldShowHomePopup({ ...base, platform: 'desktop' })).toBe(false)
    expect(shouldShowHomePopup({ ...base, standalone: true, platform: 'android' })).toBe(false)
    expect(shouldShowHomePopup({ ...base, closed: true, platform: 'ios-safari' })).toBe(false)
    expect(shouldShowHomePopup({ ...base, signedIn: false, platform: 'ios-safari' })).toBe(false)
  })
  it('fits the line to the device', () => {
    expect(homePopupLine('ios-safari', false)).toMatchObject({ strong: 'Share', strong2: 'Add to Home Screen' })
    expect(homePopupLine('android', false)).toMatchObject({ strong: '⋮', strong2: 'Add to Home screen' })
    expect(homePopupLine('android', true)).toBeNull()
  })
})

import { readFileSync } from 'node:fs'
describe('home screen popup memory', () => {
  it('forgets a close on the next page load and writes nothing to storage', () => {
    const ui = readFileSync(new URL('../ui/InstallApp.tsx', import.meta.url), 'utf8')
    const popup = ui.slice(ui.indexOf('let homePopupClosedThisVisit'))
    expect(popup).toContain('homePopupClosedThisVisit = true')
    expect(popup).not.toContain('localStorage')
    expect(popup).not.toContain('sessionStorage')
  })
})
