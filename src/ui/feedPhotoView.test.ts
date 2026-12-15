import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { AnimalFeeding, FeedLine, Horse, MealItem } from '../domain/types'
import { checkoffFeedLines, todayFeedingGroups } from '../domain/animalFeeding'
import { feedingViewItems, photosForShownText, shownFeedPhotos, unscheduledViewItems } from './feedPhotoView'

const stamp = { createdAt: 'a', updatedAt: 'a', deletedAt: null, syncStatus: 'synced' as const, deviceId: 'p' }
const horse = (patch: Partial<Horse> = {}) => ({ id: 'biscuit', name: 'Biscuit', feedByTime: false, feed: '', supplements: '', ...stamp, ...patch }) as unknown as Horse
const line = (id: string, text: string, slots: number[], patch: Partial<FeedLine> = {}) =>
  ({ id, horseId: 'biscuit', position: 0, text, photos: slots.map((slot) => ({ slot, dataUrl: null, path: 'barn/' + id + '/' + slot + '.jpg' })), ...stamp, ...patch }) as unknown as FeedLine
const meal = (id: string, taskId: string, lineId: string | null, name: string, patch: Partial<MealItem> = {}) =>
  ({ id, horseId: 'biscuit', taskId, lineId, name, amount: '', unit: '', prep: '', ...stamp, ...patch }) as unknown as MealItem
const picks = (...ids: string[]) => JSON.stringify({ feedPicks: ids.map((lineId) => ({ lineId, amount: '' })) })
const feeding = (id: string, taskId: string, grain: string) =>
  ({ id, horseId: 'biscuit', taskId, grain, hay: '', supplements: '', medications: '', ...stamp }) as unknown as AnimalFeeding

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('feed photos helpers can see (build 125)', () => {
  const lines = [
    line('l-senior', 'Purina Equine Senior, soaked mash: 1.5 qt AM, 1.5 qt PM', [2, 0]),
    line('l-cubes', 'Hay cubes, soaked: 1 lb AM and PM', []),
    line('l-system', 'Purina SystemiQ probiotic: 1 scoop daily', [2]),
  ]
  const feedings = [feeding('f-am', 't-am', picks('l-senior', 'l-cubes', 'l-system')), feeding('f-pm', 't-pm', picks('l-senior', 'l-cubes', 'l-system'))]
  const meals = [
    meal('m1', 't-am', 'l-senior', 'Purina Equine Senior, soaked mash', { amount: '1.5', unit: 'qt' }),
    meal('m2', 't-am', 'l-cubes', 'Hay cubes, soaked', { amount: '1', unit: 'lb' }),
    meal('m3', 't-am', 'l-system', 'Purina SystemiQ probiotic', { amount: '1', unit: 'scoop' }),
  ]

  it('gives each feeding item the photos of its saved feed, including meal portions, in slot order', () => {
    const view = feedingViewItems({ animal: horse(), taskId: 't-am', lines, feedings, meals })
    expect(view.map((item) => item.text)).toEqual(checkoffFeedLines({ animal: horse(), taskId: 't-am', lines, feedings, meals }))
    expect(view.map((item) => item.photos.map((photo) => photo.slot))).toEqual([[0, 2], [], [2]])
    expect(view[0].photos[0].path).toBe('barn/l-senior/0.jpg')
  })

  it('keeps the same words the check-off sheet shows today', () => {
    const groups = todayFeedingGroups({ task: { id: 't-am', horseIds: [] }, animals: [horse()], lines, feedings, meals })
    const view = feedingViewItems({ animal: horse(), taskId: 't-am', lines, feedings, meals })
    expect(groups.feeding[0].items).toEqual(view.map((item) => item.text))
    groups.feeding[0].items.forEach((text, index) => {
      expect(photosForShownText(text, view, index)).toEqual(view[index].photos)
    })
  })

  it('matches an older meal row with no feed link only when one saved feed has that name', () => {
    const old = [meal('m9', 't-pm', null, 'Purina SystemiQ probiotic', { amount: '1', unit: 'scoop' })]
    const view = feedingViewItems({ animal: horse(), taskId: 't-pm', lines, feedings, meals: old })
    const system = view.find((item) => item.text.startsWith('Purina SystemiQ'))
    expect(system?.photos.map((photo) => photo.slot)).toEqual([2])
    const twins = [...lines, line('l-system-2', 'Purina SystemiQ probiotic: 2 scoops daily', [0])]
    const unsure = feedingViewItems({ animal: horse(), taskId: 't-pm', lines: twins, feedings, meals: old })
    expect(unsure.find((item) => item.text === 'Purina SystemiQ probiotic · 1 scoop')?.photos).toEqual([])
  })

  it('shows no photos for old profile text and ignores deleted feeds and empty photo slots', () => {
    const legacy = horse({ id: 'maple', feed: 'Soaked grain' })
    const groups = todayFeedingGroups({ task: { id: 't-am', horseIds: [] }, animals: [legacy], lines: [], feedings: [], meals: [] })
    expect(groups.feeding[0].items).toEqual(['Soaked grain'])
    expect(photosForShownText('Soaked grain', feedingViewItems({ animal: legacy, taskId: 't-am', lines: [], feedings: [], meals: [] }), 0)).toEqual([])
    const gone = line('l-gone', 'Old feed', [0], { deletedAt: 'b' })
    expect(feedingViewItems({ animal: horse(), taskId: 't-am', lines: [...lines, gone], feedings, meals }).some((item) => item.text === 'Old feed')).toBe(false)
    expect(shownFeedPhotos([{ slot: 1, dataUrl: null, path: null }, { slot: 0, dataUrl: 'data:image/png;base64,AA', path: null }])).toEqual([
      { slot: 0, dataUrl: 'data:image/png;base64,AA', path: null },
    ])
  })

  it('finds photos for feed that is not on a feeding yet', () => {
    const loose = [line('l-salt', 'Salt block', [1])]
    const view = unscheduledViewItems({ animal: horse(), lines: loose, feedings: [], meals: [] })
    expect(view).toEqual([{ text: 'Salt block', photos: [{ slot: 1, dataUrl: null, path: 'barn/l-salt/1.jpg' }] }])
  })

  it('puts small read-only photos on the care card Saved feeds and on both feeding check-off views', () => {
    const card = read('./CareCard.tsx')
    expect(card).toContain('<FeedShots photos={line.photos} />')
    expect(card).toContain('feedDisplayText(line.text)')
    expect(read('./AnimalFeedings.tsx')).toContain('<FeedShots photos={photosForShownText(item, view, index)} />')
    expect(read('./PastureFeedings.tsx')).toContain('<FeedShots photos={photosForShownText(item, view, index)} />')
    const shots = read('./FeedShots.tsx')
    expect(shots).toContain('if (shown.length === 0) return null')
    expect(shots).toContain('<FeedPhoto key={photo.slot} photo={photo} />')
    expect(shots).not.toContain('onPick')
    // The enlarged photo already has a visible Back button.
    expect(read('./FeedPhoto.tsx')).toContain('<PhotoViewer')
    expect(read('./chrome.tsx')).toContain('<BackButton label="Back" onClick={onClose} />')
  })
})
