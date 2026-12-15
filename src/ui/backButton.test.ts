import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

function tsxFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...tsxFiles(path))
    else if (name.endsWith('.tsx')) out.push(path)
  }
  return out
}

describe('every overlay has Back', () => {
  it('puts a Back control on every dialog, below the status bar', () => {
    const root = new URL('../', import.meta.url)
    const files = tsxFiles(root.pathname)
    const dialogs = files.filter((file) => readFileSync(file, 'utf8').includes('role="dialog"'))
    const missing = dialogs.filter((file) => !readFileSync(file, 'utf8').includes('<BackButton'))
    expect(missing.map((file) => file.slice(file.indexOf('/src/')))).toEqual([])
    const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
    expect(css).toContain('.back')
    expect(css).toMatch(/\.back \{[^}]*min-height:\s*44px/)
    for (const selector of ['.low-feed-screen', '.water-off', '.note-full', '.backdrop']) {
      const block = css.slice(css.indexOf(selector))
      expect(block.slice(0, 400)).toContain('safe-area-inset-top')
    }
    const steps = [
      'ui/LowFeedPicker.tsx',
      'ui/LowFeedChooser.tsx',
      'ui/LowFeedNotice.tsx',
      'ui/WaterOff.tsx',
      'ui/chrome.tsx',
      'ui/sheets.tsx',
      'screens/Onboarding.tsx',
      'screens/SignIn.tsx',
      'screens/Horses.tsx',
      'screens/BarnSetup.tsx',
      'ui/CareCard.tsx',
      'ui/EventDetail.tsx',
      'screens/CalendarScreen.tsx',
    ]
    for (const step of steps) {
      expect(readFileSync(new URL(`../${step}`, import.meta.url), 'utf8')).toContain('<BackButton')
    }
  })
})
