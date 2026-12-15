let flight: Promise<boolean> | null = null
let again = false
const held = new Set<string>()

/**
 * Every caller shares one sync. A call that arrives while one is running
 * waits for it, then that sync runs once more so a report queued mid-sync is not dropped.
 */
export function runQuietSyncLocked(task: () => Promise<boolean>): Promise<boolean> {
  if (flight) {
    again = true
    return flight
  }
  const run = (async () => {
    let ok = true
    do {
      again = false
      ok = await task()
    } while (again && ok)
    return ok
  })()
  flight = run
  void run.finally(() => {
    if (flight === run) flight = null
  })
  return run
}

/** One outbox report is in flight. A second caller waits it out instead of sending again. */
export async function sendOnce(id: string, send: () => Promise<void>): Promise<'sent' | 'busy'> {
  if (held.has(id)) return 'busy'
  held.add(id)
  try {
    await send()
    return 'sent'
  } finally {
    held.delete(id)
  }
}
