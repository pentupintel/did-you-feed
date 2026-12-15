import { describe, expect, it } from 'vitest'
import { gotFeedClock, gotFeedNoticeLine, gotFeedTitle, gotFeedTodayLine, gotFeedWhoLine, planGotFeed, reportedAnimalNames } from './gotFeed'

const squirrel = { id: 'r1', picks: [{ horseId: 'sq', horseName: 'Squirrel', lineId: null, label: 'Feed (not listed)' }] }
const charlie = { id: 'r2', picks: [{ horseId: 'ch', horseName: 'Charlie', lineId: 'g', label: 'Grain' }] }

describe('got feed', () => {
  it('records the picked animal and feed, and leaves the other report open', () => {
    const plan = planGotFeed({
      reports: [squirrel, charlie],
      selected: [{ reportId: 'r1', horseId: 'sq', horseName: 'Squirrel', lineId: null, label: 'beet pulp' }],
    })
    expect(plan.clearReportIds).toEqual(['r1'])
    expect(plan.animals).toEqual([{ id: 'sq', name: 'Squirrel' }])
    expect(plan.feeds).toEqual(['beet pulp'])
    expect(planGotFeed({ reports: [squirrel, charlie], selected: [] }).clearReportIds).toEqual([])
  })

  it('does not clear a report until every one of its lines is picked', () => {
    const both = {
      id: 'r',
      picks: [
        { horseId: 'sq', horseName: 'Squirrel', lineId: 'a', label: 'Grain' },
        { horseId: 'sq', horseName: 'Squirrel', lineId: 'b', label: 'Hay' },
      ],
    }
    const one = planGotFeed({
      reports: [both],
      selected: [{ reportId: 'r', horseId: 'sq', horseName: 'Squirrel', lineId: 'a', label: 'Grain' }],
    })
    expect(one.clearReportIds).toEqual([])
    const all = planGotFeed({
      reports: [both],
      selected: [
        { reportId: 'r', horseId: 'sq', horseName: 'Squirrel', lineId: 'a', label: 'Grain' },
        { reportId: 'r', horseId: 'sq', horseName: 'Squirrel', lineId: 'b', label: 'Hay' },
      ],
    })
    expect(all.clearReportIds).toEqual(['r'])
  })

  it('uses the later confirm time on the Done today line', () => {
    expect(gotFeedClock('2026-12-06T08:38:00.000Z', '2026-12-06T09:00:00.000Z')).toBe('2026-12-06T09:00:00.000Z')
    expect(gotFeedClock('2026-12-06T09:00:00.000Z', '2026-12-06T08:38:00.000Z')).toBe('2026-12-06T09:00:00.000Z')
  })

  it('reads the way Caroline asked, and names only the reported animal', () => {
    expect(gotFeedTitle({ animals: ['Cooper'], feeds: [] })).toBe('Got feed · Cooper')
    expect(gotFeedWhoLine('Janet', '4:00 AM')).toBe('Janet · 4:00 AM')
    expect(gotFeedTodayLine({ animals: ['Cooper'], feeds: [], who: 'Janet', when: '4:00 AM' })).toBe(
      'Got feed · Cooper\nJanet · 4:00 AM',
    )
    expect(gotFeedNoticeLine({ who: 'Caroline', animals: ['Squirrel'], feeds: ['Grain'] })).toBe(
      'Caroline got feed for Squirrel (Grain).',
    )
    const names = reportedAnimalNames([squirrel, charlie], [
      { id: 'sq', name: 'Squirrel', type: 'horse' },
      { id: 'ch', name: 'Charlie', type: 'horse' },
      { id: 'pig', name: 'Wilbur', type: 'pig' },
    ], 'horse')
    expect(names).toEqual(['Squirrel', 'Charlie'])
  })
})
