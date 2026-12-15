import { describe, expect, it } from 'vitest'
import { shouldApplyRemoteAlerts } from './db'

describe('remote alerts switch', () => {
  it('copies a newer server switch and leaves a newer phone copy alone', () => {
    expect(
      shouldApplyRemoteAlerts(
        { alerts: false, updatedAt: '2026-12-01T00:00:00.000Z' },
        { alerts: true, updatedAt: '2026-12-05T00:00:00.000Z' },
      ),
    ).toBe(true)
    expect(
      shouldApplyRemoteAlerts(
        { alerts: true, updatedAt: '2026-12-06T00:00:00.000Z' },
        { alerts: false, updatedAt: '2026-12-05T00:00:00.000Z' },
      ),
    ).toBe(false)
    expect(
      shouldApplyRemoteAlerts(
        { alerts: true, updatedAt: '2026-12-01T00:00:00.000Z' },
        { alerts: true, updatedAt: '2026-12-05T00:00:00.000Z' },
      ),
    ).toBe(false)
  })
})
