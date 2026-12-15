import { describe, expect, it } from 'vitest'
import { scrubAnalyticsUrl } from './analytics'

describe('analytics url scrub', () => {
  it('drops click ids, keeps utm', () => {
    expect(scrubAnalyticsUrl('https://app.didyoufeed.com/?utm_source=facebook&fbclid=abc&src_btn=home_hero')).toBe('https://app.didyoufeed.com/?utm_source=facebook&src_btn=home_hero')
    expect(scrubAnalyticsUrl('not a url')).toBe('not a url')
  })
})
