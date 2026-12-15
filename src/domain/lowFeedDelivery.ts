import { lowFeedAllowed } from './lowFeed'

export interface LowFeedRequestBody {
  reportId: string
  barnId: string
  kind: string
  picks: unknown
  answers?: unknown
}

/** One outbox report. Live low-feed still accepts this: kind, barn, and the picked lines. */
export function lowFeedRequestBody(input: {
  reportId: string
  barnId: string
  kind: string
  picks: unknown
  answers?: unknown
}): LowFeedRequestBody {
  const body: LowFeedRequestBody = {
    reportId: input.reportId,
    barnId: input.barnId,
    kind: input.kind,
    picks: input.picks ?? [],
  }
  if (Array.isArray(input.answers) && input.answers.length > 0) body.answers = input.answers
  return body
}

export type LowFeedClaim = 'duplicate' | 'quiet' | 'push'

/** The first insert for a report id pushes. A repeat, or a push inside 30 minutes, does not. */
export function lowFeedClaimAction(input: {
  reportId: string
  now: Date
  rows: { id: string; pushedAt: string | null }[]
}): LowFeedClaim {
  const self = input.rows.find((row) => row.id === input.reportId)
  if (self?.pushedAt) return 'duplicate'
  const quiet = input.rows.some(
    (row) => row.id !== input.reportId && Boolean(row.pushedAt) && !lowFeedAllowed(row.pushedAt, input.now),
  )
  if (quiet) return 'quiet'
  return 'push'
}

/**
 * One barn at a time, matching the database lock.
 * The same report id pushes once. A second report inside 30 minutes does not.
 */
export function createLowFeedGate() {
  const rows = new Map<string, { pushedAt: string | null }>()
  let tail: Promise<void> = Promise.resolve()
  return {
    accept(reportId: string, now: Date): Promise<{ push: boolean }> {
      const run = tail.then(() => {
        const action = lowFeedClaimAction({
          reportId,
          now,
          rows: [...rows.entries()].map(([id, row]) => ({ id, pushedAt: row.pushedAt })),
        })
        if (action === 'duplicate' || action === 'quiet') return { push: false }
        rows.set(reportId, { pushedAt: now.toISOString() })
        return { push: true }
      })
      tail = run.then(
        () => undefined,
        () => undefined,
      )
      return run
    },
  }
}
