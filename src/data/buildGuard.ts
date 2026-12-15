import { decideBuild, maySync, readBuildId, type BuildDecision } from '../domain/buildGuard'

const RELOAD_KEY = 'dyf-build-reload'

export interface BuildGate {
  decision: BuildDecision
  render: boolean
  sync: boolean
}

let current: Promise<boolean> = Promise.resolve(false)
let inflight: Promise<BuildGate> | null = null

/** Sync waits on this. It stays closed until the build check finishes. */
export function syncMayStart(): Promise<boolean> {
  return current
}

export async function fetchPublishedBuild(): Promise<string | null> {
  try {
    const response = await fetch('/version.json', { cache: 'no-store' })
    if (!response.ok) return null
    return readBuildId(await response.json())
  } catch {
    return null
  }
}

export async function clearInstalledCopy(): Promise<void> {
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys()
      await Promise.all(keys.map((key) => caches.delete(key)))
    }
  } catch {
    // A cache that will not delete still has to reload.
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      const registrations = await navigator.serviceWorker.getRegistrations()
      await Promise.all(registrations.map((registration) => registration.unregister()))
    }
  } catch {
    // The reload still asks the network for a fresh copy.
  }
}

function rememberedReload(): string | null {
  try {
    return sessionStorage.getItem(RELOAD_KEY)
  } catch {
    return null
  }
}

function rememberReload(build: string): void {
  try {
    sessionStorage.setItem(RELOAD_KEY, build)
  } catch {
    // Without storage, a bad copy reloads once per open instead of looping all day.
  }
}

function forgetReload(): void {
  try {
    sessionStorage.removeItem(RELOAD_KEY)
  } catch {
    // The matching build is already running.
  }
}

/** Check /version.json. A mismatch clears the installed copy and reloads before sync. */
export function beginBuildCheck(running: string): Promise<BuildGate> {
  if (inflight) return inflight
  const run = (async (): Promise<BuildGate> => {
    const published = await fetchPublishedBuild()
    const decision = decideBuild(running, published, rememberedReload())
    if (decision === 'fresh') forgetReload()
    if (decision === 'reload' && published) {
      rememberReload(published.trim())
      await clearInstalledCopy()
      window.location.reload()
    }
    return { decision, render: decision !== 'reload', sync: maySync(decision) }
  })()
  inflight = run
  current = run.then((gate) => gate.sync).finally(() => {
    inflight = null
  })
  return run
}
