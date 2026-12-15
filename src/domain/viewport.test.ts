import { describe, expect, it, vi } from 'vitest'
import { clearSheetBodyStyles, documentShouldLock, pinViewport, type ViewportPin } from './viewport'

function fakeView(partial: Partial<ViewportPin> = {}): ViewportPin {
  return {
    scrollY: 0,
    scrollTo: vi.fn(),
    visualViewport: { offsetTop: 0 },
    document: {
      scrollingElement: { scrollTop: 0 },
      documentElement: { scrollTop: 0 },
      body: { scrollTop: 0 },
    },
    ...partial,
  }
}

describe('keyboard viewport pin', () => {
  it('scrolls back to the origin without setting a pixel shell height', () => {
    const view = fakeView({
      scrollY: 72,
      visualViewport: { offsetTop: 72 },
      document: {
        scrollingElement: { scrollTop: 72 },
        documentElement: { scrollTop: 40 },
        body: { scrollTop: 12 },
      },
    })
    pinViewport(view)
    expect(view.scrollTo).toHaveBeenCalledWith(0, 0)
    expect(view.document.scrollingElement?.scrollTop).toBe(0)
    expect(view.document.documentElement.scrollTop).toBe(0)
    expect(view.document.body.scrollTop).toBe(0)
  })

  it('does not scroll when the window is already at the top', () => {
    const view = fakeView()
    pinViewport(view)
    expect(view.scrollTo).not.toHaveBeenCalled()
  })

  it('locks the tabbed shell and leaves welcome and desktop setup free to scroll', () => {
    expect(documentShouldLock({ welcomeOpen: false, position: 'fixed', overflowY: 'hidden' })).toBe(true)
    expect(documentShouldLock({ welcomeOpen: true, position: 'static', overflowY: 'auto' })).toBe(false)
    expect(documentShouldLock({ welcomeOpen: false, position: 'static', overflowY: 'auto' })).toBe(false)
  })

  it('clears inline body styles a sheet may have left behind', () => {
    const body = { style: { overflow: 'hidden', position: 'fixed', top: '-40px', width: '100%' } }
    clearSheetBodyStyles(body)
    expect(body.style).toEqual({ overflow: '', position: '', top: '', width: '' })
  })
})
