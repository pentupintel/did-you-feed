import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { APP_VERSION } from './feedback'
import { decideBuild, maySync, readBuildId } from './buildGuard'

describe('stale client kill switch', () => {
  it('reloads a mismatched build before sync, and keeps going when the check cannot be reached', () => {
    expect(decideBuild(APP_VERSION, APP_VERSION, null)).toBe('fresh')
    expect(maySync('fresh')).toBe(true)
    expect(decideBuild(APP_VERSION, 'did-you-feed-9999', null)).toBe('reload')
    expect(maySync('reload')).toBe(false)
    expect(decideBuild(APP_VERSION, 'did-you-feed-9999', 'did-you-feed-9999')).toBe('stuck')
    expect(maySync('stuck')).toBe(false)
    expect(decideBuild(APP_VERSION, null, null)).toBe('offline')
    expect(decideBuild(APP_VERSION, '  ', null)).toBe('offline')
    expect(maySync('offline')).toBe(true)
    expect(readBuildId({ build: ' did-you-feed-54 ' })).toBe('did-you-feed-54')
    expect(readBuildId({})).toBeNull()
    expect(readBuildId(null)).toBeNull()
  })

  it('checks version.json with no-store before the app or a sync can write', () => {
    const published = JSON.parse(readFileSync(new URL('../../public/version.json', import.meta.url), 'utf8')) as { build: string }
    expect(published.build).toBe(APP_VERSION)
    const vite = readFileSync(new URL('../../vite.config.ts', import.meta.url), 'utf8')
    expect(vite).toContain(`cacheId: '${APP_VERSION}'`)
    expect(vite).toContain('**/version.json')
    expect(vite).toContain('resetNavigateDenylist')
    const nav = readFileSync(new URL('./passwordReset.ts', import.meta.url), 'utf8')
    expect(nav).toContain('/^\\/version\\.json')
    const vercel = readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')
    expect(vercel).toContain('"/version.json"')
    expect(vercel).toContain('no-store')
    const guard = readFileSync(new URL('../data/buildGuard.ts', import.meta.url), 'utf8')
    expect(guard).toContain("fetch('/version.json', { cache: 'no-store' })")
    expect(guard).toContain('caches.delete')
    expect(guard).toContain('unregister()')
    expect(guard).toContain('window.location.reload()')
    const main = readFileSync(new URL('../main.tsx', import.meta.url), 'utf8')
    expect(main.indexOf('beginBuildCheck(APP_VERSION)')).toBeLessThan(main.indexOf('createRoot('))
    const sync = readFileSync(new URL('../data/sync.ts', import.meta.url), 'utf8')
    const run = sync.slice(sync.indexOf('async function runQuietSync'))
    expect(run.indexOf('await syncMayStart()')).toBeGreaterThan(-1)
    expect(run.indexOf('await syncMayStart()')).toBeLessThan(run.indexOf('quietSync()'))
    expect(sync).toContain("visibilityState !== 'visible'")
    expect(sync).toContain('shouldTreatAsReopen')
    expect(sync).not.toContain("addEventListener('focus', resume)")
    expect(sync.indexOf('beginBuildCheck(APP_VERSION)')).toBeLessThan(sync.lastIndexOf('schedule(0)'))
  })

  it('never auto-creates water chores from onboarding, the barn, sync, or a migration', () => {
    const roots = [
      new URL('../screens/Onboarding.tsx', import.meta.url),
      new URL('../state/BarnContext.tsx', import.meta.url),
      new URL('../data/sync.ts', import.meta.url),
      new URL('../data/db.ts', import.meta.url),
      new URL('../data/remote.ts', import.meta.url),
    ]
    for (const url of roots) {
      const text = readFileSync(url, 'utf8')
      expect(text).not.toContain('ensureWaterChores')
      expect(text).not.toContain('missingWaterChoreTitles')
      expect(text).not.toContain('Water bucket')
      expect(text).not.toContain('Water troughs')
    }
    const migrations = readdirSync(new URL('../../supabase/migrations', import.meta.url))
    for (const name of migrations) {
      const text = readFileSync(new URL(`../../supabase/migrations/${name}`, import.meta.url), 'utf8')
      expect(text).not.toContain('Water bucket')
      expect(text).not.toContain('Water troughs')
    }
    const sheet = readFileSync(new URL('../ui/sheets.tsx', import.meta.url), 'utf8')
    expect(sheet).toContain('WATER_CHORES.map')
    expect(sheet).toContain('chooseWater')
  })
})