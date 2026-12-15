import { describe, expect, it } from 'vitest'
import { isTextEntry, scrollToShow, sheetViewport } from './sheetKeyboard'

describe('sheetViewport', () => {
  it('leaves the sheet alone when no keyboard is open', () => {
    expect(sheetViewport({ innerHeight: 844, viewportHeight: 844, viewportOffsetTop: 0 })).toEqual({ bottom: 844, height: 844 })
    expect(sheetViewport({ innerHeight: 844, viewportHeight: 800, viewportOffsetTop: 0 })).toEqual({ bottom: 844, height: 844 })
  })

  it('ends the sheet at the top of the keyboard', () => {
    expect(sheetViewport({ innerHeight: 844, viewportHeight: 450, viewportOffsetTop: 0 })).toEqual({ bottom: 450, height: 450 })
  })

  it('follows the visual viewport when iOS scrolls it down to the focused field', () => {
    expect(sheetViewport({ innerHeight: 844, viewportHeight: 450, viewportOffsetTop: 120 })).toEqual({ bottom: 570, height: 450 })
  })

  it('never goes past the layout viewport', () => {
    expect(sheetViewport({ innerHeight: 844, viewportHeight: 450, viewportOffsetTop: 500 })?.bottom).toBe(844)
  })

  it('does nothing without visualViewport, or while pinch-zoomed', () => {
    expect(sheetViewport({ innerHeight: 844, viewportHeight: null, viewportOffsetTop: null })).toBeNull()
    expect(sheetViewport({ innerHeight: 844, viewportHeight: 450, viewportOffsetTop: 0, scale: 1.5 })).toBeNull()
  })
})

describe('isTextEntry', () => {
  it('counts text fields and ignores checkboxes and buttons', () => {
    expect(isTextEntry({ tagName: 'INPUT', type: 'text' })).toBe(true)
    expect(isTextEntry({ tagName: 'TEXTAREA' })).toBe(true)
    expect(isTextEntry({ tagName: 'INPUT', type: 'checkbox' })).toBe(false)
    expect(isTextEntry({ tagName: 'BUTTON' })).toBe(false)
  })
})

describe('scrollToShow', () => {
  it('scrolls down so the field and the Save button under it are visible', () => {
    // Body visible from 300 to 450; field at 420-472, Save ends at 540.
    const next = scrollToShow({ scrollTop: 0, viewTop: 300, viewBottom: 450, fieldTop: 420, fieldBottom: 472, extraBottom: 540 })
    expect(next).toBe(98)
  })

  it('keeps the field visible when the Save button is too far below', () => {
    const next = scrollToShow({ scrollTop: 0, viewTop: 300, viewBottom: 400, fieldTop: 380, fieldBottom: 432, extraBottom: 700 })
    expect(next).toBe(40)
  })

  it('does not move when everything already shows', () => {
    expect(scrollToShow({ scrollTop: 0, viewTop: 300, viewBottom: 800, fieldTop: 420, fieldBottom: 472, extraBottom: 540 })).toBe(0)
  })

  it('scrolls up when the field is above the visible part', () => {
    expect(scrollToShow({ scrollTop: 200, viewTop: 300, viewBottom: 600, fieldTop: 250, fieldBottom: 300 })).toBe(142)
  })
})
