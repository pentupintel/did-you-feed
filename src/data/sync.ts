import { beginBuildCheck, syncMayStart } from './buildGuard'
import { onLocalChange } from './db'
import { APP_VERSION } from '../domain/feedback'
import { keyboardIsOpen, shouldTreatAsReopen } from '../domain/resume'
import { clearSyncHold, quietSync, syncHold } from './remote'

let started = false
let timer = 0
let delay = 1000
let running = false

function schedule(ms: number): void {
  if (syncHold() || timer) return
  timer = window.setTimeout(() => {
    timer = 0
    void runQuietSync()
  }, ms)
}

async function runQuietSync(): Promise<void> {
  if (running) return
  if (!(await syncMayStart())) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  running = true
  try {
    const ok = await quietSync()
    if (ok) delay = 1000
    else {
      delay = Math.min(delay * 2, 30_000)
      schedule(delay)
    }
  } catch (error) {
    console.error('Could not save a barn change', error)
    delay = Math.min(delay * 2, 30_000)
    schedule(delay)
  } finally {
    running = false
  }
}

/** Start invisible sync. Safe to call more than once. */
export function startQuietSync(): void {
  if (started || typeof window === 'undefined') return
  started = true
  onLocalChange(() => {
    if (running) return
    clearSyncHold()
    delay = 1000
    schedule(0)
  })
  const resume = () => {
    void beginBuildCheck(APP_VERSION).then((gate) => {
      if (gate.sync && !syncHold()) schedule(0)
    })
  }
  let hiddenAt: number | null = null
  let hiddenDuringEdit = false
  const editing = () =>
    keyboardIsOpen({
      activeTag: document.activeElement?.tagName ?? null,
      innerHeight: window.innerHeight,
      viewportHeight: window.visualViewport?.height ?? null,
    })
  window.addEventListener('online', () => {
    if (syncHold() || editing()) return
    delay = 1000
    resume()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      hiddenDuringEdit = editing()
      return
    }
    if (document.visibilityState !== 'visible') return
    const elapsed = hiddenAt == null ? 0 : Date.now() - hiddenAt
    const duringEdit = hiddenDuringEdit
    hiddenAt = null
    if (!shouldTreatAsReopen({ hiddenForMs: elapsed, hiddenDuringEdit: duringEdit, keyboardStillOpen: editing() })) return
    resume()
  })
  void syncMayStart().then((ok) => {
    if (ok) schedule(0)
  })
}
