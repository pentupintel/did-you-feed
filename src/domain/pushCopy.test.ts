import { describe, expect, it } from 'vitest'
import { clockInOffset, donePushLine } from './pushCopy'

describe('done push line', () => {
  it('says who fed the horses and the clock', () => {
    expect(
      donePushLine({
        personName: 'Sarah',
        kind: 'feeding',
        title: 'Morning feed',
        horseNames: ['Whole barn'],
        clock: '7:02 PM',
      }),
    ).toBe('Sarah fed the horses ✓ — 7:02 PM')
  })

  it('names the horses when the feeding was only some of them', () => {
    expect(
      donePushLine({
        personName: 'Sarah',
        kind: 'feeding',
        title: 'Morning feed',
        horseNames: ['Maple', 'Cinder'],
        clock: '7:02 PM',
      }),
    ).toBe('Sarah fed Maple, Cinder ✓ — 7:02 PM')
  })

  it('uses the chore title for everything that is not a feeding', () => {
    expect(
      donePushLine({
        personName: 'Alex',
        kind: 'care',
        title: 'Blankets',
        horseNames: ['Maple'],
        clock: '8:15 AM',
      }),
    ).toBe('Alex finished Blankets ✓ — 8:15 AM')
  })
})

describe('clock in offset', () => {
  it('shifts UTC by the browser offset', () => {
    expect(clockInOffset('2026-12-02T00:02:00.000Z', 300)).toBe('7:02 PM')
  })
})
